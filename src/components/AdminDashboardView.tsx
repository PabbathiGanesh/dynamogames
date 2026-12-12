import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AuctionRules,
  CappedStatus,
  CompletedAuctionSummary,
  CsvImportReport,
  DatabaseValidationReport,
  DataMode,
  Franchise,
  FranchiseCode,
  FranchisePurseImportReport,
  formatINR,
  formatINRDual,
  getHeldSlotsForFranchise,
  Player,
  PlayerAuctionStatus,
  PlayerDataSource,
  PlayerRole,
} from '../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { Button, EmptyState, Input, Select, Skeleton, Tabs } from './ui/index.ts';

function formatSourceBadge(source: PlayerDataSource): string {
  switch (source) {
    case 'OFFICIAL_PDF':
      return 'Official PDF';
    case 'OFFICIAL_RETENTION_CSV':
      return 'Retention CSV';
    case 'CUSTOM_WITHDRAWN':
      return 'Withdrawn';
    case 'CSV_IMPORT':
      return 'CSV Imported';
    case 'ADMIN_CUSTOM':
      return 'Admin Edited';
    default:
      return 'Simulator Sample';
  }
}

interface AdminDashboardViewProps {
  adminAuthenticated: boolean;
  onSetAdminAuthenticated: (authed: boolean) => void;
  franchises: Franchise[];
  players: Player[];
  rules: AuctionRules;
  completedAuctions: CompletedAuctionSummary[];
  onDataChanged: () => Promise<void>;
}

const FRANCHISE_CODES: FranchiseCode[] = [
  'CSK',
  'MI',
  'RCB',
  'KKR',
  'SRH',
  'RR',
  'DC',
  'PBKS',
  'GT',
  'LSG',
];

const EMPTY_PLAYER_FORM: Partial<Player> = {
  name: '',
  country: 'India',
  isOverseas: false,
  role: 'Batter',
  battingStyle: 'Right-hand bat',
  bowlingStyle: 'None',
  cappedStatus: 'Capped',
  basePriceLakhs: 100,
  status: 'AVAILABLE',
  previousFranchise: null,
  retainedFranchise: null,
  retainedPriceLakhs: null,
  auctionSet: 'General',
  battingRating: 80,
  bowlingRating: 45,
  fieldingRating: 80,
  notes: '',
};

export function AdminDashboardView({
  adminAuthenticated,
  onSetAdminAuthenticated,
  franchises,
  players,
  rules,
  completedAuctions,
  onDataChanged,
}: AdminDashboardViewProps) {
  const [authStatus, setAuthStatus] = useState<{
    configuredViaEnv: boolean;
    claimed: boolean;
    bootstrapDisabled: boolean;
  } | null>(null);
  const [sessionChecking, setSessionChecking] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<'players' | 'franchises' | 'rules' | 'rooms' | 'validation'>(
    'players'
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Player form state
  const [editingPlayer, setEditingPlayer] = useState<Partial<Player>>(EMPTY_PLAYER_FORM);
  const [csvText, setCsvText] = useState('');
  const [updateExistingOnImport, setUpdateExistingOnImport] = useState(false);
  const [importReport, setImportReport] = useState<CsvImportReport | null>(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const [playerSearch, setPlayerSearch] = useState('');

  // Franchise purse editor & CSV import state (Custom Simulator vs Official IPL 2027 separated)
  const [purseEdits, setPurseEdits] = useState<
    Record<string, { crore: string; officialCrore: string; notes: string }>
  >({});
  const [purseCsvText, setPurseCsvText] = useState('');
  const [purseImportTargetMode, setPurseImportTargetMode] =
    useState<DataMode>('CUSTOM_SIMULATOR');
  const [purseImportReport, setPurseImportReport] =
    useState<FranchisePurseImportReport | null>(null);
  const [importingPurseCsv, setImportingPurseCsv] = useState(false);

  // Validation report state
  const [validationReport, setValidationReport] = useState<DatabaseValidationReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Rules editor state
  const [rulesEdit, setRulesEdit] = useState<AuctionRules>(rules);

  // Active rooms list
  const [activeRooms, setActiveRooms] = useState<
    Array<{
      code: string;
      name: string;
      mode: string;
      status: string;
      participantCount: number;
      connectedCount: number;
      soldCount: number;
      unsoldCount: number;
      createdAt: string;
    }>
  >([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api
        .getAdminStatus()
        .catch(() => ({ configuredViaEnv: false, claimed: true, bootstrapDisabled: true })),
      api.getAdminSession().catch(() => ({ authenticated: false })),
    ]).then(([status, session]) => {
      if (!active) return;
      setAuthStatus(status);
      onSetAdminAuthenticated(Boolean(session.authenticated));
      setSessionChecking(false);
    });
    return () => {
      active = false;
    };
  }, [onSetAdminAuthenticated]);

  useEffect(() => {
    const map: Record<string, { crore: string; officialCrore: string; notes: string }> = {};
    for (const f of franchises) {
      map[f.code] = {
        crore: (f.initialPurseLakhs / 100).toFixed(2),
        officialCrore: ((f.officialPurseLakhs ?? f.initialPurseLakhs) / 100).toFixed(2),
        notes: f.notes || '',
      };
    }
    setPurseEdits(map);
  }, [franchises]);

  useEffect(() => {
    setRulesEdit(rules);
  }, [rules]);

  const handleAdminApiError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.status === 401) {
      onSetAdminAuthenticated(false);
      setAuthError('Your admin session expired. Please sign in again.');
      return;
    }
    setErrMsg(err instanceof Error ? err.message : fallback);
  };

  const loadAdminRooms = async () => {
    if (!adminAuthenticated) return;
    try {
      const res = await api.listAdminRooms();
      setActiveRooms(res.rooms);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSetAdminAuthenticated(false);
        setAuthError('Your admin session expired. Please sign in again.');
      }
    }
  };

  const loadValidationReport = async () => {
    setLoadingReport(true);
    try {
      const res = await api.getValidationReport();
      setValidationReport(res.report);
    } catch {
      // ignore
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    if (adminAuthenticated && tab === 'rooms') {
      loadAdminRooms();
    }
    if (adminAuthenticated && tab === 'validation') {
      loadValidationReport();
    }
  }, [adminAuthenticated, tab]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const isBootstrapMode =
        authStatus !== null && !authStatus.claimed && !authStatus.bootstrapDisabled;
      if (isBootstrapMode) {
        if (password.length < 8) {
          throw new Error('Password must be at least 8 characters.');
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        await api.bootstrapAdmin(password);
        onSetAdminAuthenticated(true);
        setAuthStatus({ configuredViaEnv: false, claimed: true, bootstrapDisabled: false });
      } else {
        await api.loginAdmin(password);
        onSetAdminAuthenticated(true);
      }
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await api.logoutAdmin().catch(() => {});
    onSetAdminAuthenticated(false);
  };

  if (sessionChecking) {
    return (
      <div className="max-w-md mx-auto px-4 sm:px-6 py-16">
        <div
          className="bg-[#121923] border border-[#222E3E] rounded-xl p-6 space-y-3"
          aria-busy="true"
          aria-label="Checking administrator session"
        >
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </div>
    );
  }

  // Unauthorized Gate (First-Run Claim OR Standard Password Login)
  if (!adminAuthenticated) {
    const isBootstrapBlocked =
      authStatus !== null && !authStatus.claimed && authStatus.bootstrapDisabled;
    const isBootstrap =
      authStatus !== null && !authStatus.claimed && !authStatus.bootstrapDisabled;

    if (isBootstrapBlocked) {
      return (
        <div className="max-w-md mx-auto px-4 sm:px-6 py-16">
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-6">
            <div className="flex items-center gap-2.5 mb-3">
              <Lock className="w-5 h-5 text-[#E0B341]" aria-hidden="true" />
              <h1 className="font-display text-2xl font-bold text-[#F3F6FA]">
                Admin setup disabled
              </h1>
            </div>
            <p className="text-xs text-[#A3B2C6] leading-relaxed">
              First-run admin bootstrap is disabled on this server. Configure{' '}
              <code className="font-mono text-[#F3F6FA]">ADMIN_PASSCODE</code> in the server
              environment to enable administrator sign-in.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-md mx-auto px-4 sm:px-6 py-16">
        <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-6">
          <div className="flex items-center gap-2.5 mb-3">
            <Lock className="w-5 h-5 text-[#E0B341]" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold text-[#F3F6FA]">
              {isBootstrap ? 'First-run admin setup' : 'Admin sign in'}
            </h1>
          </div>

          <p className="text-xs text-[#A3B2C6] leading-relaxed mb-5">
            {isBootstrap
              ? 'No admin password has been configured yet. Create a one-time hashed admin password (stored securely on the server) to manage players, purses, and auction rules.'
              : 'Admin permissions are verified on the backend using an HttpOnly session cookie. Enter your server admin passcode to manage players, franchise purses, and live rooms.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <Input
              id="admin-pass"
              type="password"
              label={isBootstrap ? 'Create admin password (min 8 chars)' : 'Admin password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={isBootstrap ? 8 : 1}
              error={authError}
            />

            {isBootstrap && (
              <Input
                id="admin-pass-confirm"
                type="password"
                label="Confirm admin password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
              />
            )}

            <Button type="submit" variant="primary" size="md" fullWidth loading={authBusy}>
              {authBusy
                ? 'Verifying…'
                : isBootstrap
                  ? 'Claim admin password & enter'
                  : 'Sign in to Control Room'}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  const notify = (msg: string) => {
    setErrMsg(null);
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    try {
      await api.savePlayer(editingPlayer);
      await onDataChanged();
      notify(`Saved player: ${editingPlayer.name}`);
      setEditingPlayer(EMPTY_PLAYER_FORM);
    } catch (err) {
      handleAdminApiError(err, 'Failed to save player.');
    }
  };

  const handleQuickStatus = async (p: Player, status: PlayerAuctionStatus) => {
    setErrMsg(null);
    try {
      await api.savePlayer({
        ...p,
        status,
        retainedFranchise: status === 'RETAINED' ? p.retainedFranchise || p.previousFranchise : null,
      });
      await onDataChanged();
      notify(`Updated ${p.name} status to ${status}.`);
    } catch (err) {
      handleAdminApiError(err, 'Failed to update status.');
    }
  };

  const handleDeletePlayer = async (p: Player) => {
    setErrMsg(null);
    try {
      await api.deletePlayer(p.id);
      await onDataChanged();
      notify(`Deleted player: ${p.name}`);
    } catch (err) {
      handleAdminApiError(err, 'Failed to delete player.');
    }
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) return;
    setErrMsg(null);
    setImportReport(null);
    setImportingCsv(true);
    try {
      const res = await api.importPlayersCsv(csvText, updateExistingOnImport);
      setImportReport(res.report);
      await onDataChanged();
      if (res.report.importedCount > 0 || res.report.updatedCount > 0) {
        setCsvText('');
        notify(
          `CSV import complete: ${res.report.importedCount} added${
            res.report.updatedCount > 0 ? `, ${res.report.updatedCount} updated` : ''
          }${
            res.report.skippedDuplicates.length > 0
              ? `, ${res.report.skippedDuplicates.length} duplicate(s) prevented`
              : ''
          }.`
        );
      } else if (res.report.errors.length > 0) {
        setErrMsg(
          `No players were imported. ${res.report.errors.length} validation error(s) found — check details below.`
        );
      } else if (res.report.skippedDuplicates.length > 0) {
        notify(
          `0 new players added — all ${res.report.skippedDuplicates.length} row(s) were skipped as duplicates.`
        );
      }
    } catch (err) {
      handleAdminApiError(err, 'CSV import failed.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleSaveFranchise = async (code: FranchiseCode) => {
    const edit = purseEdits[code];
    if (!edit) return;
    const customLakhs = Math.round(Number(edit.crore) * 100);
    const officialLakhs = Math.round(Number(edit.officialCrore) * 100);
    setErrMsg(null);
    try {
      await api.updateFranchise(code, {
        initialPurseLakhs: customLakhs,
        officialPurseLakhs: officialLakhs,
        notes: edit.notes,
      });
      await onDataChanged();
      notify(
        `Updated ${code} purses — Official: ₹${(officialLakhs / 100).toFixed(2)} Cr, Custom Simulator: ₹${(customLakhs / 100).toFixed(2)} Cr.`
      );
    } catch (err) {
      handleAdminApiError(err, 'Failed to update franchise.');
    }
  };

  const handlePurseCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPurseCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportPurseCsv = async () => {
    if (!purseCsvText.trim()) return;
    setErrMsg(null);
    setPurseImportReport(null);
    setImportingPurseCsv(true);
    try {
      const res = await api.importFranchisePursesCsv(purseCsvText, purseImportTargetMode);
      setPurseImportReport(res.report);
      await onDataChanged();
      if (res.report.updatedCount > 0) {
        setPurseCsvText('');
        notify(
          `Updated ${res.report.updatedCount} franchise purse(s) for ${
            purseImportTargetMode === 'OFFICIAL' ? 'Official IPL 2027 Mode' : 'Custom Simulator Mode'
          }.`
        );
      } else if (res.report.errors.length > 0) {
        setErrMsg(`Franchise purse CSV had ${res.report.errors.length} error(s).`);
      }
    } catch (err) {
      handleAdminApiError(err, 'Franchise purse CSV import failed.');
    } finally {
      setImportingPurseCsv(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    try {
      await api.updateRules(rulesEdit);
      await onDataChanged();
      notify('Auction rules updated for all new rooms.');
    } catch (err) {
      handleAdminApiError(err, 'Failed to update rules.');
    }
  };

  const filteredPlayers = players.filter((p) => {
    const q = playerSearch.trim().toLowerCase();
    if (!q) return true;
    return `${p.name} ${p.country} ${p.role} ${p.status} ${p.previousFranchise || ''} ${p.retainedFranchise || ''}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#222E3E]">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#4ADE80]">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Verified admin session</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3F6FA] tracking-tight mt-1">
            Admin Control Room
          </h1>
        </div>

        <Button variant="secondary" size="sm" onClick={handleLogout}>
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>Sign out</span>
        </Button>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="mt-4 text-xs text-[#4ADE80] bg-[#15803D]/12 border border-[#15803D]/35 rounded-xl px-4 py-3"
        >
          {statusMsg}
        </div>
      )}
      {errMsg && (
        <div
          role="alert"
          className="mt-4 text-xs text-[#F87171] bg-[#B91C1C]/12 border border-[#B91C1C]/40 rounded-xl px-4 py-3"
        >
          {errMsg}
        </div>
      )}

      {/* Admin Section Tabs */}
      <div className="mt-6 overflow-x-auto pb-1">
        <Tabs
          ariaLabel="Admin control room sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'players', label: 'Players & Retentions' },
            { value: 'franchises', label: 'Franchise Purses' },
            { value: 'rules', label: 'Auction Rules' },
            { value: 'rooms', label: 'Rooms & Records' },
            { value: 'validation', label: 'Validation Report' },
          ]}
        />
      </div>

      {/* TAB 1: PLAYERS & CSV */}
      {tab === 'players' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Add / Edit Player Form */}
            <form
              onSubmit={handleSavePlayer}
              className="lg:col-span-7 bg-[#121923] border border-[#222E3E] rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#222E3E]">
                <h2 className="font-display text-xl font-bold text-[#F3F6FA]">
                  {editingPlayer.id ? `Edit player: ${editingPlayer.name}` : 'Add new player'}
                </h2>
                {editingPlayer.id && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingPlayer(EMPTY_PLAYER_FORM)}
                  >
                    Clear / New
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Input
                  label="Player name"
                  type="text"
                  required
                  value={editingPlayer.name || ''}
                  onChange={(e) => setEditingPlayer({ ...editingPlayer, name: e.target.value })}
                />
                <Input
                  label="Country"
                  type="text"
                  required
                  value={editingPlayer.country || ''}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      country: e.target.value,
                      isOverseas: e.target.value.trim().toLowerCase() !== 'india',
                    })
                  }
                />
                <Select
                  label="Role"
                  value={editingPlayer.role || 'Batter'}
                  onChange={(e) =>
                    setEditingPlayer({ ...editingPlayer, role: e.target.value as PlayerRole })
                  }
                >
                  <option value="Batter">Batter</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-rounder">All-rounder</option>
                  <option value="Wicketkeeper-batter">Wicketkeeper-batter</option>
                  <option value="Not Specified">Not Specified</option>
                </Select>
                <Select
                  label="Auction status"
                  value={editingPlayer.status || 'AVAILABLE'}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      status: e.target.value as PlayerAuctionStatus,
                    })
                  }
                >
                  <option value="AVAILABLE">Available in Auction Pool</option>
                  <option value="RETAINED">Retained by Franchise</option>
                  <option value="WITHDRAWN">Withdrawn (Excluded)</option>
                </Select>
                <Input
                  label="Base price (Lakhs INR)"
                  type="number"
                  monospace
                  min={editingPlayer.status === 'RETAINED' ? 0 : 20}
                  max={3000}
                  value={editingPlayer.basePriceLakhs ?? 100}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      basePriceLakhs: Number(e.target.value),
                    })
                  }
                />
                <Select
                  label="C/U/A status"
                  value={editingPlayer.cappedStatus || 'Capped'}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      cappedStatus: e.target.value as CappedStatus,
                    })
                  }
                >
                  <option value="Capped">Capped</option>
                  <option value="Uncapped">Uncapped</option>
                  <option value="Associate">Associate</option>
                  <option value="Not Specified">Not Specified</option>
                </Select>
                <Select
                  label="Previous franchise"
                  value={editingPlayer.previousFranchise || ''}
                  onChange={(e) =>
                    setEditingPlayer({
                      ...editingPlayer,
                      previousFranchise: (e.target.value || null) as FranchiseCode | null,
                    })
                  }
                >
                  <option value="">None</option>
                  {FRANCHISE_CODES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
                {editingPlayer.status === 'RETAINED' && (
                  <>
                    <Select
                      label="Retained franchise"
                      value={editingPlayer.retainedFranchise || ''}
                      onChange={(e) =>
                        setEditingPlayer({
                          ...editingPlayer,
                          retainedFranchise: (e.target.value || null) as FranchiseCode | null,
                        })
                      }
                    >
                      <option value="">Select franchise</option>
                      {FRANCHISE_CODES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                    <Input
                      label="Retained price (Lakhs)"
                      type="number"
                      monospace
                      min={20}
                      max={3000}
                      value={
                        editingPlayer.retainedPriceLakhs ?? editingPlayer.basePriceLakhs ?? 200
                      }
                      onChange={(e) =>
                        setEditingPlayer({
                          ...editingPlayer,
                          retainedPriceLakhs: Number(e.target.value),
                        })
                      }
                    />
                  </>
                )}
                <Input
                  label="Batting style"
                  type="text"
                  value={editingPlayer.battingStyle || ''}
                  onChange={(e) =>
                    setEditingPlayer({ ...editingPlayer, battingStyle: e.target.value })
                  }
                />
                <Input
                  label="Bowling style"
                  type="text"
                  value={editingPlayer.bowlingStyle || ''}
                  onChange={(e) =>
                    setEditingPlayer({ ...editingPlayer, bowlingStyle: e.target.value })
                  }
                />
                <div className="sm:col-span-2">
                  <Input
                    label="Notes (optional)"
                    type="text"
                    value={editingPlayer.notes || ''}
                    onChange={(e) => setEditingPlayer({ ...editingPlayer, notes: e.target.value })}
                    placeholder="e.g. Simulator sample note or withdrawal reason"
                  />
                </div>
              </div>

              <Button type="submit" variant="primary" size="md">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{editingPlayer.id ? 'Save changes' : 'Add player to database'}</span>
              </Button>
            </form>

            {/* CSV Import / Export */}
            <div className="lg:col-span-5 bg-[#121923] border border-[#222E3E] rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#F3F6FA]">
                  CSV import &amp; export
                </h2>
                <p className="text-xs text-[#A3B2C6] mt-1 leading-relaxed">
                  Upload or paste a CSV with columns like{' '}
                  <span className="font-mono text-[#F3F6FA]">
                    name, country, role, base_price_lakhs, status, previous_franchise
                  </span>
                  . Export the current database first to use as a template.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <label className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5 text-[#E0B341]" aria-hidden="true" />
                    <span>Load .CSV file</span>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={handleCsvFileUpload}
                      className="hidden"
                    />
                  </label>
                  <a
                    href="/api/players/export.csv"
                    download="ipl-2027-players.csv"
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#A3B2C6] hover:text-[#F3F6FA] bg-[#0B1017] hover:bg-[#182230] border border-[#222E3E] rounded-[10px] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Export template CSV</span>
                  </a>
                </div>

                <textarea
                  rows={5}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="name,country,role,base_price_lakhs,status,previous_franchise,batting_style,bowling_style,capped_status&#10;Riyan Parag,India,All-rounder,150,AVAILABLE,RR,Right-hand bat,Right-arm legbreak,Capped"
                  className="mt-3 w-full font-mono text-xs bg-[#0B1017] border border-[#222E3E] focus:border-[#E0B341] focus:outline-none rounded-[10px] p-3 text-[#F3F6FA] placeholder-[#8899AE]"
                />

                <label className="mt-3 flex items-center gap-2 text-xs text-[#A3B2C6] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updateExistingOnImport}
                    onChange={(e) => setUpdateExistingOnImport(e.target.checked)}
                    className="accent-[#15803D]"
                  />
                  <span>Update matching existing players instead of skipping duplicates</span>
                </label>

                {importReport && (
                  <div className="mt-3 bg-[#0E141D] border border-[#222E3E] rounded-lg p-3 text-xs space-y-2">
                    <div className="font-semibold text-[#F3F6FA]">
                      Import summary ({importReport.totalRowsProcessed} row
                      {importReport.totalRowsProcessed === 1 ? '' : 's'} checked)
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span className="text-[#4ADE80]">{importReport.importedCount} added</span>
                      <span aria-hidden="true" className="text-[#8899AE]">
                        ·
                      </span>
                      <span className="text-[#E0B341]">{importReport.updatedCount} updated</span>
                      <span aria-hidden="true" className="text-[#8899AE]">
                        ·
                      </span>
                      <span className="text-[#A3B2C6]">
                        {importReport.skippedDuplicates.length} duplicate(s) skipped
                      </span>
                      <span aria-hidden="true" className="text-[#8899AE]">
                        ·
                      </span>
                      <span className="text-[#F87171]">
                        {importReport.errors.length} error(s)
                      </span>
                    </div>

                    {importReport.skippedDuplicates.length > 0 && (
                      <div className="pt-2 border-t border-[#222E3E] space-y-1 max-h-24 overflow-y-auto">
                        <div className="text-[#E0B341] font-medium">Skipped duplicates:</div>
                        {importReport.skippedDuplicates.map((d, idx) => (
                          <div key={idx} className="text-[#A3B2C6]">
                            Row {d.row} ({d.name}): {d.reason}
                          </div>
                        ))}
                      </div>
                    )}

                    {importReport.errors.length > 0 && (
                      <div className="pt-2 border-t border-[#222E3E] space-y-1 max-h-24 overflow-y-auto">
                        <div className="text-[#F87171] font-medium">Validation errors:</div>
                        {importReport.errors.map((er, idx) => (
                          <div key={idx} className="text-[#F87171]">
                            Row {er.row}: {er.message}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <Button
                type="button"
                variant="accent"
                size="md"
                fullWidth
                loading={importingCsv}
                disabled={importingCsv || !csvText.trim()}
                onClick={handleImportCsv}
              >
                {importingCsv ? 'Importing CSV…' : 'Import players from CSV'}
              </Button>
            </div>
          </div>

          {/* Existing Players Table with Quick Actions */}
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#F3F6FA]">
                  Manage player records ({filteredPlayers.length})
                </h2>
                <p className="text-xs text-[#8899AE] mt-0.5">
                  Official TATA IPL 2027 PDF auction pool (282 lots, Sets 1–39) + uploaded
                  retention CSV (183 retained, Marco Jansen marked WITHDRAWN).
                </p>
              </div>
              <div className="sm:w-72">
                <Input
                  type="text"
                  aria-label="Filter player records"
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  placeholder="Filter by name, status, team…"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#222E3E] text-[#8899AE]">
                    <th className="py-2.5 pr-3 font-medium">Player</th>
                    <th className="py-2.5 px-3 font-medium">Role / Origin</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Base / Ret</th>
                    <th className="py-2.5 pl-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222E3E]">
                  {filteredPlayers.map((p) => (
                    <tr key={p.id} className="hover:bg-[#182230]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[#F3F6FA]">
                          {p.serialNumber ? (
                            <span className="font-mono text-[#E0B341] mr-1.5 tabular-nums">
                              #{p.serialNumber}
                            </span>
                          ) : null}
                          {p.name}
                        </div>
                        <div className="text-[11px] text-[#8899AE]">
                          {p.setCode ? `Set ${p.setNumber} · ${p.setCode} · ` : ''}
                          {formatSourceBadge(p.dataSource)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[#A3B2C6]">
                        {p.officialSpecialism || p.role} · {p.country} · {p.cappedStatus}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={
                            p.status === 'WITHDRAWN'
                              ? 'text-[#F87171] font-semibold'
                              : p.status === 'RETAINED'
                                ? 'text-[#38BDF8]'
                                : 'text-[#4ADE80]'
                          }
                        >
                          {p.status}
                          {p.retainedFranchise ? ` (${p.retainedFranchise})` : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#F3F6FA] tabular-nums whitespace-nowrap">
                        {p.status === 'RETAINED'
                          ? p.retainedPriceLakhs && p.retainedPriceLakhs > 0
                            ? formatINRDual(p.retainedPriceLakhs)
                            : 'Undisclosed'
                          : formatINRDual(p.basePriceLakhs)}
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => setEditingPlayer(p)}
                          className="text-[#E0B341] hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        {p.status !== 'WITHDRAWN' ? (
                          <button
                            type="button"
                            onClick={() => handleQuickStatus(p, 'WITHDRAWN')}
                            className="text-[#F87171] hover:underline cursor-pointer"
                          >
                            Mark withdrawn
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleQuickStatus(p, 'AVAILABLE')}
                            className="text-[#4ADE80] hover:underline cursor-pointer"
                          >
                            Restore to pool
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeletePlayer(p)}
                          aria-label={`Delete ${p.name}`}
                          className="text-[#8899AE] hover:text-[#F87171] inline-flex align-middle cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FRANCHISE PURSES */}
      {tab === 'franchises' && (
        <div className="mt-6 space-y-6">
          {/* Franchise Purse CSV Importer */}
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-[#F3F6FA]">
                  Import franchise purses via CSV
                </h2>
                <p className="text-xs text-[#A3B2C6] mt-1 max-w-2xl leading-relaxed">
                  Official IPL 2027 purses and Custom Simulator purses are stored independently so
                  custom experiments never overwrite official figures. Upload or paste a CSV with{' '}
                  <span className="font-mono text-[#F3F6FA]">franchise,purse_cr,notes</span> or{' '}
                  <span className="font-mono text-[#F3F6FA]">franchise,purse_lakhs,notes</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Select
                  aria-label="Target purse mode"
                  value={purseImportTargetMode}
                  onChange={(e) => setPurseImportTargetMode(e.target.value as DataMode)}
                >
                  <option value="CUSTOM_SIMULATOR">Target: Custom Simulator Mode</option>
                  <option value="OFFICIAL">Target: Official IPL 2027 Mode</option>
                </Select>
                <label className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#E0B341]" aria-hidden="true" />
                  <span>Load purse .CSV</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handlePurseCsvFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <textarea
              rows={3}
              value={purseCsvText}
              onChange={(e) => setPurseCsvText(e.target.value)}
              placeholder="franchise,purse_cr,notes&#10;PBKS,18.60,Updated official IPL 2027 purse&#10;CSK,55.00,Updated official IPL 2027 purse"
              className="w-full font-mono text-xs bg-[#0B1017] border border-[#222E3E] focus:border-[#E0B341] focus:outline-none rounded-[10px] p-3 text-[#F3F6FA] placeholder-[#8899AE]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="accent"
                size="sm"
                loading={importingPurseCsv}
                disabled={importingPurseCsv || !purseCsvText.trim()}
                onClick={handleImportPurseCsv}
              >
                {importingPurseCsv ? 'Importing purses…' : 'Apply purse CSV'}
              </Button>

              {purseImportReport && (
                <div className="text-xs font-mono tabular-nums text-[#A3B2C6]">
                  <span className="text-[#4ADE80]">{purseImportReport.updatedCount} updated</span>
                  <span aria-hidden="true" className="mx-2 text-[#8899AE]">
                    ·
                  </span>
                  <span className="text-[#F87171]">
                    {purseImportReport.errors.length} error(s)
                  </span>
                </div>
              )}
            </div>

            {purseImportReport && purseImportReport.errors.length > 0 && (
              <div className="bg-[#0B1017] border border-[#B91C1C]/40 rounded-lg p-3 text-xs text-[#F87171] space-y-1">
                {purseImportReport.errors.map((e, i) => (
                  <div key={i}>
                    Row {e.row}: {e.message}
                  </div>
                ))}
              </div>
            )}
          </div>

          {(() => {
            const totalOfficialLakhs = franchises.reduce(
              (sum, f) => sum + (f.officialPurseLakhs ?? f.initialPurseLakhs),
              0
            );
            const retainedByTeam = new Map<string, { total: number; overseas: number }>();
            for (const p of players) {
              if (p.status === 'RETAINED' && p.retainedFranchise) {
                const prev = retainedByTeam.get(p.retainedFranchise) || { total: 0, overseas: 0 };
                prev.total += 1;
                if (p.isOverseas) prev.overseas += 1;
                retainedByTeam.set(p.retainedFranchise, prev);
              }
            }
            const totalOpenSlots = franchises.reduce((sum, f) => {
              const ret = retainedByTeam.get(f.code)?.total ?? 0;
              const held = getHeldSlotsForFranchise(f.code).length;
              return sum + Math.max(0, rules.maxSquadSize - (ret + held));
            }, 0);
            const totalOpenOverseas = franchises.reduce((sum, f) => {
              const retOs = retainedByTeam.get(f.code)?.overseas ?? 0;
              const heldOs = getHeldSlotsForFranchise(f.code).filter((s) => s.isOverseas).length;
              return sum + Math.max(0, rules.maxOverseas - (retOs + heldOs));
            }, 0);

            return (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                    <div className="text-xs text-[#8899AE]">Total official purse (10 teams)</div>
                    <div className="font-mono text-xl font-bold text-[#F3F6FA] tabular-nums mt-1">
                      ₹{(totalOfficialLakhs / 100).toFixed(2)} Cr
                    </div>
                  </div>
                  <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                    <div className="text-xs text-[#8899AE]">Total open squad slots</div>
                    <div className="font-mono text-xl font-bold text-[#F3F6FA] tabular-nums mt-1">
                      {totalOpenSlots}
                    </div>
                  </div>
                  <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                    <div className="text-xs text-[#8899AE]">Total open overseas slots</div>
                    <div className="font-mono text-xl font-bold text-[#E0B341] tabular-nums mt-1">
                      {totalOpenOverseas}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {franchises.map((f) => {
                    const edit = purseEdits[f.code] || {
                      crore: (f.initialPurseLakhs / 100).toFixed(2),
                      officialCrore: ((f.officialPurseLakhs ?? f.initialPurseLakhs) / 100).toFixed(
                        2
                      ),
                      notes: f.notes || '',
                    };
                    const teamRet = retainedByTeam.get(f.code) || { total: 0, overseas: 0 };
                    const teamHeld = getHeldSlotsForFranchise(f.code);
                    const heldTotal = teamHeld.length;
                    const heldOs = teamHeld.filter((s) => s.isOverseas).length;
                    const effectiveTotal = teamRet.total + heldTotal;
                    const effectiveOs = teamRet.overseas + heldOs;
                    const teamOpenSlots = Math.max(0, rules.maxSquadSize - effectiveTotal);
                    const teamOpenOs = Math.max(0, rules.maxOverseas - effectiveOs);
                    return (
                      <div
                        key={f.code}
                        className="bg-[#121923] border border-[#222E3E] rounded-xl p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <FranchiseCrest
                              code={f.code}
                              primaryColor={f.primaryColor}
                              secondaryColor={f.secondaryColor}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-[#F3F6FA] truncate">
                                {f.name}
                              </div>
                              <div className="text-xs text-[#8899AE] font-mono tabular-nums">
                                {f.code} · {teamOpenSlots} slots open ({effectiveTotal}/
                                {rules.maxSquadSize}) · {teamOpenOs} OS open ({effectiveOs}/
                                {rules.maxOverseas})
                                {heldTotal > 0 ? ' · +1 held (Jansen)' : ''}
                              </div>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => handleSaveFranchise(f.code)}
                          >
                            <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Save</span>
                          </Button>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <Input
                            label="Official IPL 2027 purse (₹ Cr)"
                            type="number"
                            monospace
                            step="0.05"
                            min="1"
                            max="200"
                            value={edit.officialCrore}
                            onChange={(e) =>
                              setPurseEdits({
                                ...purseEdits,
                                [f.code]: { ...edit, officialCrore: e.target.value },
                              })
                            }
                          />
                          <Input
                            label="Custom simulator purse (₹ Cr)"
                            type="number"
                            monospace
                            step="0.05"
                            min="1"
                            max="200"
                            value={edit.crore}
                            onChange={(e) =>
                              setPurseEdits({
                                ...purseEdits,
                                [f.code]: { ...edit, crore: e.target.value },
                              })
                            }
                          />
                          <div className="col-span-2">
                            <Input
                              label="Purse notes"
                              type="text"
                              value={edit.notes}
                              onChange={(e) =>
                                setPurseEdits({
                                  ...purseEdits,
                                  [f.code]: { ...edit, notes: e.target.value },
                                })
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* TAB 3: AUCTION RULES */}
      {tab === 'rules' && (
        <form
          onSubmit={handleSaveRules}
          className="mt-6 max-w-2xl bg-[#121923] border border-[#222E3E] rounded-xl p-6 space-y-5"
        >
          <h2 className="font-display text-2xl font-bold text-[#F3F6FA]">
            Configurable auction rules
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Maximum squad size"
              type="number"
              monospace
              min={11}
              max={30}
              value={rulesEdit.maxSquadSize}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, maxSquadSize: Number(e.target.value) })
              }
            />
            <Input
              label="Maximum overseas players"
              type="number"
              monospace
              min={4}
              max={12}
              value={rulesEdit.maxOverseas}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, maxOverseas: Number(e.target.value) })
              }
            />
            <Input
              label="Countdown per valid bid (seconds)"
              type="number"
              monospace
              min={5}
              max={30}
              value={rulesEdit.countdownSeconds}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, countdownSeconds: Number(e.target.value) })
              }
            />
            <Input
              label="AI minimum squad target"
              type="number"
              monospace
              min={11}
              max={25}
              value={rulesEdit.minSquadSize}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, minSquadSize: Number(e.target.value) })
              }
            />
            <Input
              label="Bid increment < ₹1 Cr (Lakhs)"
              type="number"
              monospace
              min={5}
              max={50}
              value={rulesEdit.bidIncrementLowLakhs}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, bidIncrementLowLakhs: Number(e.target.value) })
              }
            />
            <Input
              label="Bid increment ₹1–5 Cr (Lakhs)"
              type="number"
              monospace
              min={10}
              max={100}
              value={rulesEdit.bidIncrementMidLakhs}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, bidIncrementMidLakhs: Number(e.target.value) })
              }
            />
            <Input
              label="Bid increment ₹5 Cr+ (Lakhs)"
              type="number"
              monospace
              min={25}
              max={200}
              value={rulesEdit.bidIncrementHighLakhs}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, bidIncrementHighLakhs: Number(e.target.value) })
              }
            />
            <Input
              label="AI reaction speed (ms)"
              type="number"
              monospace
              min={600}
              max={3500}
              step={100}
              value={rulesEdit.aiDecisionSpeedMs}
              onChange={(e) =>
                setRulesEdit({ ...rulesEdit, aiDecisionSpeedMs: Number(e.target.value) })
              }
            />
          </div>

          <Button type="submit" variant="primary" size="md">
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>Save auction rules</span>
          </Button>
        </form>
      )}

      {/* TAB 4: ACTIVE ROOMS & ARCHIVED RECORDS */}
      {tab === 'rooms' && (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-bold text-[#F3F6FA]">
                Active auction rooms ({activeRooms.length})
              </h2>
              <Button type="button" variant="ghost" size="sm" onClick={loadAdminRooms}>
                Refresh
              </Button>
            </div>
            {activeRooms.length === 0 ? (
              <EmptyState
                className="border-0 bg-transparent py-6"
                title="No active rooms"
                description="Live solo and multiplayer rooms appear here while running."
              />
            ) : (
              <div className="divide-y divide-[#222E3E]">
                {activeRooms.map((r) => (
                  <div key={r.code} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-[#F3F6FA]">
                        {r.name} <span className="font-mono text-[#E0B341]">({r.code})</span>
                      </div>
                      <div className="text-[#8899AE] mt-0.5">
                        {r.status} · {r.connectedCount}/{r.participantCount} online · {r.soldCount}{' '}
                        sold
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={async () => {
                        try {
                          await api.closeAdminRoom(r.code);
                          loadAdminRooms();
                          notify(`Closed room ${r.code}.`);
                        } catch (err) {
                          handleAdminApiError(err, 'Failed to close room.');
                        }
                      }}
                    >
                      Close
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5">
            <h2 className="font-display text-xl font-bold text-[#F3F6FA] mb-4">
              Completed auction records ({completedAuctions.length})
            </h2>
            {completedAuctions.length === 0 ? (
              <EmptyState
                className="border-0 bg-transparent py-6"
                title="No archived auctions"
                description="Finished auctions saved in Results appear here."
              />
            ) : (
              <div className="divide-y divide-[#222E3E]">
                {completedAuctions.map((a) => (
                  <div key={a.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-[#F3F6FA]">
                        {a.roomName}{' '}
                        <span className="font-mono text-[#E0B341]">({a.roomCode})</span>
                      </div>
                      <div className="text-[#8899AE] mt-0.5">
                        {a.totalPlayersSold} sold · {formatINR(a.totalSpendLakhs)} ·{' '}
                        {new Date(a.completedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={async () => {
                        try {
                          await api.deleteCompletedAuction(a.id);
                          await onDataChanged();
                          notify(`Deleted archived auction ${a.roomCode}.`);
                        } catch (err) {
                          handleAdminApiError(err, 'Failed to delete archived auction.');
                        }
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: DATABASE VALIDATION REPORT */}
      {tab === 'validation' && (
        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#F3F6FA]">
                IPL 2027 database validation report
              </h2>
              <p className="text-xs text-[#8899AE] mt-0.5">
                Live integrity audit computed directly from the SQLite database.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={loadingReport}
              onClick={loadValidationReport}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#E0B341] ${loadingReport ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{loadingReport ? 'Checking…' : 'Refresh audit'}</span>
            </Button>
          </div>

          {!validationReport ? (
            <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-6 space-y-3">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <>
              {/* Top Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                  <div className="text-[11px] text-[#8899AE]">Official auction pool</div>
                  <div className="font-mono text-2xl font-bold text-[#F3F6FA] tabular-nums mt-1">
                    {validationReport.officialPdfAuctionPlayers}
                  </div>
                  <div className="text-[11px] text-[#8899AE] mt-0.5 tabular-nums">
                    {validationReport.totalAuctionPlayers} total available
                  </div>
                </div>
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                  <div className="text-[11px] text-[#8899AE]">Retained players</div>
                  <div className="font-mono text-2xl font-bold text-[#E0B341] tabular-nums mt-1">
                    {validationReport.totalRetainedPlayers}
                  </div>
                  <div className="text-[11px] text-[#8899AE] mt-0.5">184 CSV − Marco Jansen</div>
                </div>
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                  <div className="text-[11px] text-[#8899AE]">Withdrawn players</div>
                  <div className="font-mono text-2xl font-bold text-[#F87171] tabular-nums mt-1">
                    {validationReport.totalWithdrawnPlayers}
                  </div>
                  <div className="text-[11px] text-[#8899AE] mt-0.5">Excluded from pool</div>
                </div>
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                  <div className="text-[11px] text-[#8899AE]">Official sets</div>
                  <div className="font-mono text-2xl font-bold text-[#F3F6FA] tabular-nums mt-1">
                    {validationReport.totalOfficialSets}
                  </div>
                  <div className="text-[11px] text-[#8899AE] mt-0.5">Set 1 BA1 → Set 39 UAL9</div>
                </div>
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
                  <div className="text-[11px] text-[#8899AE]">Franchises</div>
                  <div className="font-mono text-2xl font-bold text-[#F3F6FA] tabular-nums mt-1">
                    {validationReport.totalFranchises}
                  </div>
                  <div className="text-[11px] text-[#8899AE] mt-0.5">All IPL 2027 teams</div>
                </div>
              </div>

              {/* Marco Jansen & Integrity Checks */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80]" aria-hidden="true" />
                    <h3 className="font-display text-lg font-bold text-[#F3F6FA]">
                      Marco Jansen removal &amp; integrity checks
                    </h3>
                  </div>
                  <div className="divide-y divide-[#222E3E] text-xs">
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">Removed from retained squads</span>
                      <span className="font-mono font-semibold text-[#4ADE80]">
                        {validationReport.marcoJansenCheck.removedFromRetained
                          ? 'VERIFIED (YES)'
                          : 'FAILED'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">Excluded from active auction pool</span>
                      <span className="font-mono font-semibold text-[#4ADE80]">
                        {validationReport.marcoJansenCheck.excludedFromAuctionPool
                          ? 'VERIFIED (YES)'
                          : 'FAILED'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">PBKS retained squad count</span>
                      <span className="font-mono font-semibold text-[#F3F6FA] tabular-nums">
                        {validationReport.marcoJansenCheck.pbksRetainedCount} players
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">Marco Jansen DB status</span>
                      <span className="font-mono font-semibold text-[#F87171]">
                        {validationReport.marcoJansenCheck.statusInDb}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">PDF serials 1–282 contiguous</span>
                      <span className="font-mono font-semibold text-[#4ADE80]">
                        {validationReport.integrityChecks.pdfSerialContiguous1To282
                          ? 'PASS'
                          : 'FAIL'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">PDF sets 1–39 contiguous</span>
                      <span className="font-mono font-semibold text-[#4ADE80]">
                        {validationReport.integrityChecks.pdfSetsContiguous1To39 ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">Duplicate player records</span>
                      <span className="font-mono text-[#F3F6FA] tabular-nums">
                        {validationReport.integrityChecks.duplicateRecords.length}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">Retained / auction pool overlap</span>
                      <span className="font-mono text-[#F3F6FA] tabular-nums">
                        {validationReport.integrityChecks.retainedAndAuctionOverlap.length}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#8899AE]">Invalid base prices</span>
                      <span className="font-mono text-[#F3F6FA] tabular-nums">
                        {validationReport.integrityChecks.invalidBasePrices.length}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Uploaded Files Audit + Missing Source Fields */}
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#F3F6FA] mb-2">
                      Uploaded source files audit
                    </h3>
                    <div className="divide-y divide-[#222E3E] text-xs">
                      {validationReport.uploadedFilesAudit.map((f) => (
                        <div key={f.file} className="py-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#F3F6FA] truncate">{f.file}</span>
                            <span
                              className={`font-mono font-semibold shrink-0 ${
                                f.status === 'IMPORTED' ? 'text-[#4ADE80]' : 'text-[#E0B341]'
                              }`}
                            >
                              {f.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#8899AE]">{f.note}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#222E3E]">
                    <h4 className="text-xs font-semibold text-[#E0B341] mb-2">
                      Uninvented missing fields in source files
                    </h4>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-[#8899AE] font-mono tabular-nums">
                      <div>
                        Retained missing role:{' '}
                        <span className="text-[#F3F6FA]">
                          {validationReport.integrityChecks.missingDataSummary.retainedMissingRole}
                        </span>
                      </div>
                      <div>
                        Retained missing price:{' '}
                        <span className="text-[#F3F6FA]">
                          {validationReport.integrityChecks.missingDataSummary.retainedMissingPrice}
                        </span>
                      </div>
                      <div>
                        Retained OS country blank:{' '}
                        <span className="text-[#F3F6FA]">
                          {
                            validationReport.integrityChecks.missingDataSummary
                              .retainedMissingOverseasCountry
                          }
                        </span>
                      </div>
                      <div>
                        PDF blank bowling style:{' '}
                        <span className="text-[#F3F6FA]">
                          {
                            validationReport.integrityChecks.missingDataSummary
                              .auctionMissingBowlingStyle
                          }
                        </span>
                      </div>
                      <div>
                        PDF blank 2026 team:{' '}
                        <span className="text-[#F3F6FA]">
                          {
                            validationReport.integrityChecks.missingDataSummary
                              .auctionMissingPreviousFranchise
                          }
                        </span>
                      </div>
                      <div>
                        PDF blank state assoc:{' '}
                        <span className="text-[#F3F6FA]">
                          {
                            validationReport.integrityChecks.missingDataSummary
                              .auctionMissingStateAssociation
                          }
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Retained Per Franchise + Specialisms */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5">
                  <h3 className="font-display text-lg font-bold text-[#F3F6FA] mb-3">
                    Retained players per franchise ({validationReport.totalRetainedPlayers} total)
                  </h3>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#222E3E] text-[#8899AE]">
                        <th className="py-2 pr-3 font-medium">Franchise</th>
                        <th className="py-2 px-3 font-medium text-right">Total</th>
                        <th className="py-2 px-3 font-medium text-right">Indian</th>
                        <th className="py-2 px-3 font-medium text-right">Overseas</th>
                        <th className="py-2 pl-3 font-medium text-right">Traded</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222E3E] font-mono tabular-nums">
                      {validationReport.retainedPerFranchise.map((r) => (
                        <tr key={r.franchiseCode}>
                          <td className="py-2 pr-3 text-[#F3F6FA] font-semibold">
                            {r.franchiseCode}
                          </td>
                          <td className="py-2 px-3 text-right text-[#E0B341]">{r.total}</td>
                          <td className="py-2 px-3 text-right text-[#A3B2C6]">{r.indian}</td>
                          <td className="py-2 px-3 text-right text-[#A3B2C6]">{r.overseas}</td>
                          <td className="py-2 pl-3 text-right text-[#8899AE]">{r.traded}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5 space-y-5">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#F3F6FA] mb-3">
                      Auction pool by official specialism
                    </h3>
                    <div className="divide-y divide-[#222E3E] text-xs">
                      {validationReport.playersPerSpecialism.map((sp) => (
                        <div
                          key={sp.specialism}
                          className="py-2 flex items-center justify-between"
                        >
                          <span className="text-[#A3B2C6]">{sp.specialism}</span>
                          <span className="font-mono font-semibold text-[#F3F6FA] tabular-nums">
                            {sp.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-bold text-[#F3F6FA] mb-3">
                      Auction pool by official category
                    </h3>
                    <div className="divide-y divide-[#222E3E] text-xs">
                      {validationReport.playersPerCategory.map((cat) => (
                        <div key={cat.categoryName} className="py-1.5 flex justify-between">
                          <span className="text-[#A3B2C6]">{cat.categoryName}</span>
                          <span className="font-mono text-[#F3F6FA] tabular-nums">
                            {cat.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Complete 39-Set Breakdown Table */}
              <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5">
                <h3 className="font-display text-lg font-bold text-[#F3F6FA] mb-3">
                  Complete official set sequence ({validationReport.playersPerSet.length} sets)
                </h3>
                <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#222E3E] text-[#8899AE]">
                        <th className="py-2 pr-3 font-medium">Set #</th>
                        <th className="py-2 px-3 font-medium">Set code</th>
                        <th className="py-2 px-3 font-medium">Official category</th>
                        <th className="py-2 px-3 font-medium">Serial range</th>
                        <th className="py-2 pl-3 font-medium text-right">Players</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222E3E]">
                      {validationReport.playersPerSet.map((s) => (
                        <tr key={`${s.setNumber}-${s.setCode}`}>
                          <td className="py-2 pr-3 font-mono text-[#F3F6FA] tabular-nums">
                            Set {s.setNumber}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold text-[#E0B341]">
                            {s.setCode}
                          </td>
                          <td className="py-2 px-3 text-[#A3B2C6]">{s.categoryName}</td>
                          <td className="py-2 px-3 font-mono text-[#8899AE] tabular-nums">
                            #{s.startSerial} – #{s.endSerial}
                          </td>
                          <td className="py-2 pl-3 text-right font-mono font-semibold text-[#F3F6FA] tabular-nums">
                            {s.count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
