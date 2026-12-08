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
  Player,
  PlayerAuctionStatus,
  PlayerDataSource,
  PlayerRole,
} from '../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';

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

  const [tab, setTab] = useState<'players' | 'franchises' | 'rules' | 'rooms' | 'validation'>('players');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Player form state
  const [editingPlayer, setEditingPlayer] = useState<Partial<Player>>({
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
  });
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
  const [purseImportTargetMode, setPurseImportTargetMode] = useState<DataMode>('CUSTOM_SIMULATOR');
  const [purseImportReport, setPurseImportReport] = useState<FranchisePurseImportReport | null>(null);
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
      <div className="max-w-md mx-auto px-6 py-16">
        <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-6 text-center text-xs text-[#94A3B8]">
          Verifying administrator session...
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
        <div className="max-w-md mx-auto px-6 py-16">
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-6">
            <div className="flex items-center gap-2.5 mb-4">
              <Lock className="w-5 h-5 text-[#D4AF37]" />
              <h1 className="font-display text-2xl font-bold text-white">
                Administrator Setup Disabled
              </h1>
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              First-run admin bootstrap is disabled on this server. Configure{' '}
              <code className="text-[#CBD5E1]">ADMIN_PASSCODE</code> in the server environment to
              enable administrator sign-in.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-md mx-auto px-6 py-16">
        <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <Lock className="w-5 h-5 text-[#D4AF37]" />
            <h1 className="font-display text-2xl font-bold text-white">
              {isBootstrap ? 'First-Run Admin Setup' : 'Admin Dashboard Sign In'}
            </h1>
          </div>

          <p className="text-xs text-[#94A3B8] leading-relaxed mb-5">
            {isBootstrap
              ? 'No admin password has been configured yet. Create a one-time hashed admin password (stored securely on the server) to lock and manage players, purses, and auction rules.'
              : 'Admin permissions are verified strictly on the backend using an HttpOnly session cookie. Enter your server admin passcode to manage the player database, franchise purses, and live rooms.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-pass"
                className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
              >
                {isBootstrap ? 'Create Admin Password (min 8 chars)' : 'Admin Password'}
              </label>
              <input
                id="admin-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={isBootstrap ? 8 : 1}
                className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3.5 py-2.5 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            {isBootstrap && (
              <div>
                <label
                  htmlFor="admin-pass-confirm"
                  className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                >
                  Confirm Admin Password
                </label>
                <input
                  id="admin-pass-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                  className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3.5 py-2.5 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            )}

            {authError && (
              <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-3 text-sm font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {authBusy
                ? 'Verifying...'
                : isBootstrap
                  ? 'Claim Admin Password & Enter'
                  : 'Sign In to Admin Dashboard'}
            </button>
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
      setEditingPlayer({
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
      });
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
      const res = await api.importFranchisePursesCsv(
        purseCsvText,
        purseImportTargetMode
      );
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
    <div className="max-w-[1280px] mx-auto px-6 py-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#1F2B38]">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#22C55E]">
            <ShieldCheck className="w-4 h-4" />
            <span>Server-Verified Admin Session</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1">
            Admin Control Dashboard
          </h1>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#CBD5E1] bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out Admin</span>
        </button>
      </div>

      {statusMsg && (
        <div className="mt-4 text-xs text-[#22C55E] bg-[#16A34A]/10 border border-[#16A34A]/30 rounded-lg px-4 py-2.5">
          {statusMsg}
        </div>
      )}
      {errMsg && (
        <div className="mt-4 text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-4 py-2.5">
          {errMsg}
        </div>
      )}

      {/* Admin Section Tabs */}
      <div className="mt-6 flex flex-wrap items-center gap-1 p-1 bg-[#111922] border border-[#1F2B38] rounded-lg w-fit">
        {(
          [
            { id: 'players', label: 'Players & Retentions' },
            { id: 'franchises', label: 'Franchise Purses' },
            { id: 'rules', label: 'Auction Rules' },
            { id: 'rooms', label: 'Rooms & Records' },
            { id: 'validation', label: 'Validation Report' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === t.id ? 'bg-[#D4AF37] text-[#0A0F14] font-semibold' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: PLAYERS & CSV */}
      {tab === 'players' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Add / Edit Player Form */}
            <form
              onSubmit={handleSavePlayer}
              className="lg:col-span-7 bg-[#111922] border border-[#1F2B38] rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-white">
                  {editingPlayer.id ? `Edit Player: ${editingPlayer.name}` : 'Add New Player'}
                </h2>
                {editingPlayer.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPlayer({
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
                      })
                    }
                    className="text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    Clear / New
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[#94A3B8] mb-1">Player Name</label>
                  <input
                    type="text"
                    required
                    value={editingPlayer.name || ''}
                    onChange={(e) => setEditingPlayer({ ...editingPlayer, name: e.target.value })}
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#94A3B8] mb-1">Country</label>
                  <input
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
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#94A3B8] mb-1">Role</label>
                  <select
                    value={editingPlayer.role || 'Batter'}
                    onChange={(e) =>
                      setEditingPlayer({ ...editingPlayer, role: e.target.value as PlayerRole })
                    }
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  >
                    <option value="Batter">Batter</option>
                    <option value="Bowler">Bowler</option>
                    <option value="All-rounder">All-rounder</option>
                    <option value="Wicketkeeper-batter">Wicketkeeper-batter</option>
                    <option value="Not Specified">Not Specified</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#94A3B8] mb-1">Auction Status</label>
                  <select
                    value={editingPlayer.status || 'AVAILABLE'}
                    onChange={(e) =>
                      setEditingPlayer({
                        ...editingPlayer,
                        status: e.target.value as PlayerAuctionStatus,
                      })
                    }
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  >
                    <option value="AVAILABLE">Available in Auction Pool</option>
                    <option value="RETAINED">Retained by Franchise</option>
                    <option value="WITHDRAWN">Withdrawn (Excluded)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#94A3B8] mb-1">Base Price (Lakhs INR)</label>
                  <input
                    type="number"
                    min={editingPlayer.status === 'RETAINED' ? 0 : 20}
                    max={3000}
                    value={editingPlayer.basePriceLakhs ?? 100}
                    onChange={(e) =>
                      setEditingPlayer({
                        ...editingPlayer,
                        basePriceLakhs: Number(e.target.value),
                      })
                    }
                    className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#94A3B8] mb-1">C/U/A Status</label>
                  <select
                    value={editingPlayer.cappedStatus || 'Capped'}
                    onChange={(e) =>
                      setEditingPlayer({
                        ...editingPlayer,
                        cappedStatus: e.target.value as CappedStatus,
                      })
                    }
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  >
                    <option value="Capped">Capped</option>
                    <option value="Uncapped">Uncapped</option>
                    <option value="Associate">Associate</option>
                    <option value="Not Specified">Not Specified</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#94A3B8] mb-1">Previous Franchise</label>
                  <select
                    value={editingPlayer.previousFranchise || ''}
                    onChange={(e) =>
                      setEditingPlayer({
                        ...editingPlayer,
                        previousFranchise: (e.target.value || null) as FranchiseCode | null,
                      })
                    }
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  >
                    <option value="">None</option>
                    {FRANCHISE_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                {editingPlayer.status === 'RETAINED' && (
                  <>
                    <div>
                      <label className="block text-[#94A3B8] mb-1">Retained Franchise</label>
                      <select
                        value={editingPlayer.retainedFranchise || ''}
                        onChange={(e) =>
                          setEditingPlayer({
                            ...editingPlayer,
                            retainedFranchise: (e.target.value || null) as FranchiseCode | null,
                          })
                        }
                        className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                      >
                        <option value="">Select Franchise</option>
                        {FRANCHISE_CODES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[#94A3B8] mb-1">Retained Price (Lakhs)</label>
                      <input
                        type="number"
                        min={20}
                        max={3000}
                        value={editingPlayer.retainedPriceLakhs ?? editingPlayer.basePriceLakhs ?? 200}
                        onChange={(e) =>
                          setEditingPlayer({
                            ...editingPlayer,
                            retainedPriceLakhs: Number(e.target.value),
                          })
                        }
                        className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-[#94A3B8] mb-1">Batting Style</label>
                  <input
                    type="text"
                    value={editingPlayer.battingStyle || ''}
                    onChange={(e) =>
                      setEditingPlayer({ ...editingPlayer, battingStyle: e.target.value })
                    }
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#94A3B8] mb-1">Bowling Style</label>
                  <input
                    type="text"
                    value={editingPlayer.bowlingStyle || ''}
                    onChange={(e) =>
                      setEditingPlayer({ ...editingPlayer, bowlingStyle: e.target.value })
                    }
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[#94A3B8] mb-1">Notes (optional)</label>
                  <input
                    type="text"
                    value={editingPlayer.notes || ''}
                    onChange={(e) =>
                      setEditingPlayer({ ...editingPlayer, notes: e.target.value })
                    }
                    placeholder="e.g. Simulator sample note or withdrawal reason"
                    className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{editingPlayer.id ? 'Save Changes' : 'Add Player to Database'}</span>
              </button>
            </form>

            {/* CSV Import / Export */}
            <div className="lg:col-span-5 bg-[#111922] border border-[#1F2B38] rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  CSV Import & Export
                </h2>
                <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                  Upload or paste a CSV with columns like{' '}
                  <span className="font-mono text-[#CBD5E1]">
                    name, country, role, base_price_lakhs, status, previous_franchise
                  </span>
                  . Export the current database first to use as a template.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#17222E] hover:bg-[#1F2E3D] border border-[#2B3B4E] rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Load .CSV File</span>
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
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] bg-[#0A0F14] hover:bg-[#17222E] border border-[#1F2B38] rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Template CSV</span>
                  </a>
                </div>

                <textarea
                  rows={5}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="name,country,role,base_price_lakhs,status,previous_franchise,batting_style,bowling_style,capped_status&#10;Riyan Parag,India,All-rounder,150,AVAILABLE,RR,Right-hand bat,Right-arm legbreak,Capped"
                  className="mt-3 w-full font-mono text-xs bg-[#0A0F14] border border-[#263445] rounded-lg p-3 text-white placeholder-[#64748B]"
                />

                <label className="mt-3 flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updateExistingOnImport}
                    onChange={(e) => setUpdateExistingOnImport(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Update matching existing players instead of skipping duplicates</span>
                </label>

                {importReport && (
                  <div className="mt-3 bg-[#0A0F14] border border-[#263445] rounded-lg p-3 text-xs space-y-2">
                    <div className="font-semibold text-white">
                      Import Summary ({importReport.totalRowsProcessed} row
                      {importReport.totalRowsProcessed === 1 ? '' : 's'} checked)
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span className="text-[#22C55E]">{importReport.importedCount} added</span>
                      <span aria-hidden="true" className="text-[#64748B]">·</span>
                      <span className="text-[#D4AF37]">{importReport.updatedCount} updated</span>
                      <span aria-hidden="true" className="text-[#64748B]">·</span>
                      <span className="text-[#F59E0B]">
                        {importReport.skippedDuplicates.length} duplicate(s) skipped
                      </span>
                      <span aria-hidden="true" className="text-[#64748B]">·</span>
                      <span className="text-[#F87171]">
                        {importReport.errors.length} error(s)
                      </span>
                    </div>

                    {importReport.skippedDuplicates.length > 0 && (
                      <div className="pt-2 border-t border-[#1F2B38] space-y-1 max-h-24 overflow-y-auto">
                        <div className="text-[#F59E0B] font-medium">Skipped Duplicates:</div>
                        {importReport.skippedDuplicates.map((d, idx) => (
                          <div key={idx} className="text-[#94A3B8]">
                            Row {d.row} ({d.name}): {d.reason}
                          </div>
                        ))}
                      </div>
                    )}

                    {importReport.errors.length > 0 && (
                      <div className="pt-2 border-t border-[#1F2B38] space-y-1 max-h-24 overflow-y-auto">
                        <div className="text-[#F87171] font-medium">Validation Errors:</div>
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

              <button
                type="button"
                disabled={importingCsv || !csvText.trim()}
                onClick={handleImportCsv}
                className="w-full py-2.5 text-xs font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {importingCsv ? 'Importing CSV...' : 'Import Players from CSV'}
              </button>
            </div>
          </div>

          {/* Existing Players Table with Quick Actions */}
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Manage Player Records ({filteredPlayers.length})
                </h2>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  Official TATA IPL 2027 PDF auction pool (282 lots, Sets 1–39) + uploaded retention CSV (183 retained, Marco Jansen marked WITHDRAWN).
                </p>
              </div>
              <input
                type="text"
                value={playerSearch}
                onChange={(e) => setPlayerSearch(e.target.value)}
                placeholder="Filter players by name, status, or franchise..."
                className="sm:w-72 bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1F2B38] text-[#94A3B8]">
                    <th className="py-2.5 pr-3">Player</th>
                    <th className="py-2.5 px-3">Role / Origin</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Base / Ret</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F2B38]">
                  {filteredPlayers.map((p) => (
                    <tr key={p.id} className="hover:bg-[#17222E]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-white">
                          {p.serialNumber ? (
                            <span className="font-mono text-[#D4AF37] mr-1.5 tabular-nums">
                              #{p.serialNumber}
                            </span>
                          ) : null}
                          {p.name}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {p.setCode ? `Set ${p.setNumber} · ${p.setCode} · ` : ''}
                          {formatSourceBadge(p.dataSource)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[#94A3B8]">
                        {p.officialSpecialism || p.role} · {p.country} · {p.cappedStatus}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={
                            p.status === 'WITHDRAWN'
                              ? 'text-[#F87171] font-semibold'
                              : p.status === 'RETAINED'
                                ? 'text-[#D4AF37]'
                                : 'text-[#22C55E]'
                          }
                        >
                          {p.status}
                          {p.retainedFranchise ? ` (${p.retainedFranchise})` : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-white tabular-nums whitespace-nowrap">
                        {p.status === 'RETAINED'
                          ? p.retainedPriceLakhs && p.retainedPriceLakhs > 0
                            ? formatINRDual(p.retainedPriceLakhs)
                            : 'Not Disclosed'
                          : formatINRDual(p.basePriceLakhs)}
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setEditingPlayer(p)}
                          className="text-[#D4AF37] hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        {p.status !== 'WITHDRAWN' ? (
                          <button
                            type="button"
                            onClick={() => handleQuickStatus(p, 'WITHDRAWN')}
                            className="text-[#F87171] hover:underline cursor-pointer"
                          >
                            Mark Withdrawn
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleQuickStatus(p, 'AVAILABLE')}
                            className="text-[#22C55E] hover:underline cursor-pointer"
                          >
                            Restore to Pool
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeletePlayer(p)}
                          aria-label={`Delete ${p.name}`}
                          className="text-[#94A3B8] hover:text-[#F87171] inline-flex align-middle cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Import Franchise Purses via CSV
                </h2>
                <p className="text-xs text-[#94A3B8] mt-1 max-w-2xl leading-relaxed">
                  Official IPL 2027 purses and Custom Simulator purses are stored independently so
                  custom simulator experiments never overwrite official figures. Upload or paste a
                  CSV with columns{' '}
                  <span className="font-mono text-[#CBD5E1]">franchise,purse_cr,notes</span> or{' '}
                  <span className="font-mono text-[#CBD5E1]">franchise,purse_lakhs,notes</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  aria-label="Target purse mode"
                  value={purseImportTargetMode}
                  onChange={(e) => setPurseImportTargetMode(e.target.value as DataMode)}
                  className="bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-xs text-white"
                >
                  <option value="CUSTOM_SIMULATOR">Target: Custom Simulator Mode</option>
                  <option value="OFFICIAL">Target: Official IPL 2027 Mode</option>
                </select>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#17222E] hover:bg-[#1F2E3D] border border-[#2B3B4E] rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Load Purse .CSV</span>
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
              placeholder="franchise,purse_cr,notes&#10;PBKS,17.60,Updated official IPL 2027 purse&#10;CSK,55.00,Updated official IPL 2027 purse"
              className="w-full font-mono text-xs bg-[#0A0F14] border border-[#263445] rounded-lg p-3 text-white placeholder-[#64748B]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={importingPurseCsv || !purseCsvText.trim()}
                onClick={handleImportPurseCsv}
                className="px-4 py-2 text-xs font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {importingPurseCsv ? 'Importing Purses...' : 'Apply Purse CSV'}
              </button>

              {purseImportReport && (
                <div className="text-xs font-mono tabular-nums text-[#CBD5E1]">
                  <span className="text-[#22C55E]">{purseImportReport.updatedCount} updated</span>
                  <span aria-hidden="true" className="mx-2 text-[#64748B]">·</span>
                  <span className="text-[#F87171]">
                    {purseImportReport.errors.length} error(s)
                  </span>
                </div>
              )}
            </div>

            {purseImportReport && purseImportReport.errors.length > 0 && (
              <div className="bg-[#0A0F14] border border-[#DC2626]/30 rounded-lg p-3 text-xs text-[#F87171] space-y-1">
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
              return sum + Math.max(0, rules.maxSquadSize - ret);
            }, 0);
            const totalOpenOverseas = franchises.reduce((sum, f) => {
              const retOs = retainedByTeam.get(f.code)?.overseas ?? 0;
              return sum + Math.max(0, rules.maxOverseas - retOs);
            }, 0);

            return (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                    <div className="text-xs text-[#94A3B8]">Total Official Purse (10 Teams)</div>
                    <div className="font-mono text-xl font-bold text-[#22C55E] tabular-nums mt-1">
                      ₹{(totalOfficialLakhs / 100).toFixed(2)} Cr
                    </div>
                  </div>
                  <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                    <div className="text-xs text-[#94A3B8]">Total Available Squad Slots</div>
                    <div className="font-mono text-xl font-bold text-[#38BDF8] tabular-nums mt-1">
                      {totalOpenSlots}
                    </div>
                  </div>
                  <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                    <div className="text-xs text-[#94A3B8]">Total Available Overseas Slots</div>
                    <div className="font-mono text-xl font-bold text-[#D4AF37] tabular-nums mt-1">
                      {totalOpenOverseas}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {franchises.map((f) => {
                    const edit = purseEdits[f.code] || {
                      crore: (f.initialPurseLakhs / 100).toFixed(2),
                      officialCrore: ((f.officialPurseLakhs ?? f.initialPurseLakhs) / 100).toFixed(2),
                      notes: f.notes || '',
                    };
                    const teamRet = retainedByTeam.get(f.code) || { total: 0, overseas: 0 };
                    const teamOpenSlots = Math.max(0, rules.maxSquadSize - teamRet.total);
                    const teamOpenOs = Math.max(0, rules.maxOverseas - teamRet.overseas);
                    return (
                      <div
                        key={f.code}
                        className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <FranchiseCrest
                              code={f.code}
                              primaryColor={f.primaryColor}
                              secondaryColor={f.secondaryColor}
                              size="sm"
                            />
                            <div>
                              <div className="font-semibold text-sm text-white">{f.name}</div>
                              <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                                {f.code} · {teamOpenSlots} slots open ({teamRet.total}/{rules.maxSquadSize}) · {teamOpenOs} OS open ({teamRet.overseas}/{rules.maxOverseas})
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSaveFranchise(f.code)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>Save</span>
                          </button>
                        </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[#D4AF37] mb-1">
                        Official IPL 2027 Purse (₹ Cr)
                      </label>
                      <input
                        type="number"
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
                        className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[#94A3B8] mb-1">
                        Custom Simulator Purse (₹ Cr)
                      </label>
                      <input
                        type="number"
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
                        className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[#94A3B8] mb-1">Purse Notes</label>
                      <input
                        type="text"
                        value={edit.notes}
                        onChange={(e) =>
                          setPurseEdits({
                            ...purseEdits,
                            [f.code]: { ...edit, notes: e.target.value },
                          })
                        }
                        className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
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
          className="mt-6 max-w-2xl bg-[#111922] border border-[#1F2B38] rounded-xl p-6 space-y-4"
        >
          <h2 className="font-display text-2xl font-semibold text-white">
            Configurable Auction Rules
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-[#94A3B8] mb-1">Maximum Squad Size</label>
              <input
                type="number"
                min={11}
                max={30}
                value={rulesEdit.maxSquadSize}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, maxSquadSize: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#94A3B8] mb-1">Maximum Overseas Players</label>
              <input
                type="number"
                min={4}
                max={12}
                value={rulesEdit.maxOverseas}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, maxOverseas: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#94A3B8] mb-1">Countdown per Valid Bid (seconds)</label>
              <input
                type="number"
                min={5}
                max={30}
                value={rulesEdit.countdownSeconds}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, countdownSeconds: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#94A3B8] mb-1">AI Minimum Squad Target</label>
              <input
                type="number"
                min={11}
                max={25}
                value={rulesEdit.minSquadSize}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, minSquadSize: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#94A3B8] mb-1">Bid Increment &lt; ₹1 Cr (Lakhs)</label>
              <input
                type="number"
                min={5}
                max={50}
                value={rulesEdit.bidIncrementLowLakhs}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, bidIncrementLowLakhs: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#94A3B8] mb-1">Bid Increment ₹1–5 Cr (Lakhs)</label>
              <input
                type="number"
                min={10}
                max={100}
                value={rulesEdit.bidIncrementMidLakhs}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, bidIncrementMidLakhs: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#94A3B8] mb-1">Bid Increment ₹5 Cr+ (Lakhs)</label>
              <input
                type="number"
                min={25}
                max={200}
                value={rulesEdit.bidIncrementHighLakhs}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, bidIncrementHighLakhs: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#94A3B8] mb-1">AI Reaction Speed (ms)</label>
              <input
                type="number"
                min={600}
                max={3500}
                step={100}
                value={rulesEdit.aiDecisionSpeedMs}
                onChange={(e) =>
                  setRulesEdit({ ...rulesEdit, aiDecisionSpeedMs: Number(e.target.value) })
                }
                className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2 text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Save Auction Rules</span>
          </button>
        </form>
      )}

      {/* TAB 4: ACTIVE ROOMS & ARCHIVED RECORDS */}
      {tab === 'rooms' && (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-semibold text-white">
                Active Auction Rooms ({activeRooms.length})
              </h2>
              <button
                type="button"
                onClick={loadAdminRooms}
                className="text-xs text-[#D4AF37] hover:underline cursor-pointer"
              >
                Refresh
              </button>
            </div>
            {activeRooms.length === 0 ? (
              <p className="text-xs text-[#94A3B8] py-4">No active rooms running.</p>
            ) : (
              <div className="divide-y divide-[#1F2B38]">
                {activeRooms.map((r) => (
                  <div key={r.code} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-white">
                        {r.name} <span className="font-mono text-[#D4AF37]">({r.code})</span>
                      </div>
                      <div className="text-[#94A3B8] mt-0.5">
                        {r.status} · {r.connectedCount}/{r.participantCount} online · {r.soldCount} sold
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.closeAdminRoom(r.code);
                          loadAdminRooms();
                          notify(`Closed room ${r.code}.`);
                        } catch (err) {
                          handleAdminApiError(err, 'Failed to close room.');
                        }
                      }}
                      className="text-[#F87171] hover:underline cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
            <h2 className="font-display text-xl font-semibold text-white mb-4">
              Completed Auction Records ({completedAuctions.length})
            </h2>
            {completedAuctions.length === 0 ? (
              <p className="text-xs text-[#94A3B8] py-4">No completed auctions saved yet.</p>
            ) : (
              <div className="divide-y divide-[#1F2B38]">
                {completedAuctions.map((a) => (
                  <div key={a.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-white">
                        {a.roomName} <span className="font-mono text-[#D4AF37]">({a.roomCode})</span>
                      </div>
                      <div className="text-[#94A3B8] mt-0.5">
                        {a.totalPlayersSold} sold · {formatINR(a.totalSpendLakhs)} ·{' '}
                        {new Date(a.completedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.deleteCompletedAuction(a.id);
                          await onDataChanged();
                          notify(`Deleted archived auction ${a.roomCode}.`);
                        } catch (err) {
                          handleAdminApiError(err, 'Failed to delete archived auction.');
                        }
                      }}
                      className="text-[#F87171] hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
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
              <h2 className="font-display text-2xl font-semibold text-white">
                IPL 2027 Database Validation Report
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Live integrity audit computed directly from the SQLite database.
              </p>
            </div>
            <button
              type="button"
              onClick={loadValidationReport}
              disabled={loadingReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#17222E] hover:bg-[#1F2E3D] border border-[#2B3B4E] rounded-lg cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loadingReport ? 'animate-spin' : ''}`} />
              <span>{loadingReport ? 'Checking...' : 'Refresh Audit'}</span>
            </button>
          </div>

          {!validationReport ? (
            <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-8 text-center text-xs text-[#94A3B8]">
              Loading validation audit...
            </div>
          ) : (
            <>
              {/* Top Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                  <div className="text-[11px] text-[#94A3B8]">Official Auction Pool</div>
                  <div className="font-mono text-2xl font-bold text-[#22C55E] tabular-nums mt-1">
                    {validationReport.officialPdfAuctionPlayers}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                    {validationReport.totalAuctionPlayers} total available
                  </div>
                </div>
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                  <div className="text-[11px] text-[#94A3B8]">Retained Players</div>
                  <div className="font-mono text-2xl font-bold text-[#D4AF37] tabular-nums mt-1">
                    {validationReport.totalRetainedPlayers}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">
                    184 CSV − Marco Jansen
                  </div>
                </div>
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                  <div className="text-[11px] text-[#94A3B8]">Withdrawn Players</div>
                  <div className="font-mono text-2xl font-bold text-[#F87171] tabular-nums mt-1">
                    {validationReport.totalWithdrawnPlayers}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">
                    Excluded from pool
                  </div>
                </div>
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                  <div className="text-[11px] text-[#94A3B8]">Official Sets</div>
                  <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
                    {validationReport.totalOfficialSets}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">
                    Set 1 BA1 → Set 39 UAL9
                  </div>
                </div>
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
                  <div className="text-[11px] text-[#94A3B8]">Franchises</div>
                  <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
                    {validationReport.totalFranchises}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">
                    All IPL 2027 teams
                  </div>
                </div>
              </div>

              {/* Marco Jansen & Integrity Checks */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
                    <h3 className="font-display text-lg font-semibold text-white">
                      Marco Jansen Removal & Integrity Verification
                    </h3>
                  </div>
                  <div className="divide-y divide-[#1F2B38] text-xs">
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">Removed from Retained Squads</span>
                      <span className="font-mono font-semibold text-[#22C55E]">
                        {validationReport.marcoJansenCheck.removedFromRetained ? 'VERIFIED (YES)' : 'FAILED'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">Excluded from Active Auction Pool</span>
                      <span className="font-mono font-semibold text-[#22C55E]">
                        {validationReport.marcoJansenCheck.excludedFromAuctionPool ? 'VERIFIED (YES)' : 'FAILED'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">PBKS Retained Squad Count</span>
                      <span className="font-mono font-semibold text-white tabular-nums">
                        {validationReport.marcoJansenCheck.pbksRetainedCount} players
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">Marco Jansen DB Status</span>
                      <span className="font-mono font-semibold text-[#F87171]">
                        {validationReport.marcoJansenCheck.statusInDb}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">PDF Serials 1–282 Contiguous</span>
                      <span className="font-mono font-semibold text-[#22C55E]">
                        {validationReport.integrityChecks.pdfSerialContiguous1To282 ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">PDF Sets 1–39 Contiguous</span>
                      <span className="font-mono font-semibold text-[#22C55E]">
                        {validationReport.integrityChecks.pdfSetsContiguous1To39 ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">Duplicate Player Records</span>
                      <span className="font-mono text-white tabular-nums">
                        {validationReport.integrityChecks.duplicateRecords.length}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">Retained / Auction Pool Overlap</span>
                      <span className="font-mono text-white tabular-nums">
                        {validationReport.integrityChecks.retainedAndAuctionOverlap.length}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="text-[#94A3B8]">Invalid Base Prices</span>
                      <span className="font-mono text-white tabular-nums">
                        {validationReport.integrityChecks.invalidBasePrices.length}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Uploaded Files Audit + Missing Source Fields */}
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white mb-2">
                      Uploaded Source Files Audit
                    </h3>
                    <div className="divide-y divide-[#1F2B38] text-xs">
                      {validationReport.uploadedFilesAudit.map((f) => (
                        <div key={f.file} className="py-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-white truncate">{f.file}</span>
                            <span
                              className={`font-mono font-semibold shrink-0 ${
                                f.status === 'IMPORTED' ? 'text-[#22C55E]' : 'text-[#F59E0B]'
                              }`}
                            >
                              {f.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#94A3B8]">{f.note}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#1F2B38]">
                    <h4 className="text-xs font-semibold text-[#D4AF37] mb-2">
                      Uninvented Missing Fields in Source Files
                    </h4>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-[#94A3B8] font-mono tabular-nums">
                      <div>
                        Retained missing role:{' '}
                        <span className="text-white">
                          {validationReport.integrityChecks.missingDataSummary.retainedMissingRole}
                        </span>
                      </div>
                      <div>
                        Retained missing price:{' '}
                        <span className="text-white">
                          {validationReport.integrityChecks.missingDataSummary.retainedMissingPrice}
                        </span>
                      </div>
                      <div>
                        Retained OS country blank:{' '}
                        <span className="text-white">
                          {validationReport.integrityChecks.missingDataSummary.retainedMissingOverseasCountry}
                        </span>
                      </div>
                      <div>
                        PDF blank bowling style:{' '}
                        <span className="text-white">
                          {validationReport.integrityChecks.missingDataSummary.auctionMissingBowlingStyle}
                        </span>
                      </div>
                      <div>
                        PDF blank 2026 team:{' '}
                        <span className="text-white">
                          {validationReport.integrityChecks.missingDataSummary.auctionMissingPreviousFranchise}
                        </span>
                      </div>
                      <div>
                        PDF blank state assoc:{' '}
                        <span className="text-white">
                          {validationReport.integrityChecks.missingDataSummary.auctionMissingStateAssociation}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Retained Per Franchise + Specialisms */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
                  <h3 className="font-display text-lg font-semibold text-white mb-3">
                    Retained Players per Franchise ({validationReport.totalRetainedPlayers} Total)
                  </h3>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1F2B38] text-[#94A3B8]">
                        <th className="py-2 pr-3">Franchise</th>
                        <th className="py-2 px-3 text-right">Total</th>
                        <th className="py-2 px-3 text-right">Indian</th>
                        <th className="py-2 px-3 text-right">Overseas</th>
                        <th className="py-2 pl-3 text-right">Traded</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2B38] font-mono tabular-nums">
                      {validationReport.retainedPerFranchise.map((r) => (
                        <tr key={r.franchiseCode}>
                          <td className="py-2 pr-3 text-white font-semibold">{r.franchiseCode}</td>
                          <td className="py-2 px-3 text-right text-[#D4AF37]">{r.total}</td>
                          <td className="py-2 px-3 text-right text-[#CBD5E1]">{r.indian}</td>
                          <td className="py-2 px-3 text-right text-[#CBD5E1]">{r.overseas}</td>
                          <td className="py-2 pl-3 text-right text-[#94A3B8]">{r.traded}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5 space-y-5">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white mb-3">
                      Auction Pool by Official Specialism
                    </h3>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {validationReport.playersPerSpecialism.map((sp) => (
                        <div
                          key={sp.specialism}
                          className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg px-3 py-2 flex items-center justify-between"
                        >
                          <span className="text-[#CBD5E1]">{sp.specialism}</span>
                          <span className="font-mono font-bold text-[#22C55E] tabular-nums">
                            {sp.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-semibold text-white mb-3">
                      Auction Pool by Official Category
                    </h3>
                    <div className="divide-y divide-[#1F2B38] text-xs">
                      {validationReport.playersPerCategory.map((cat) => (
                        <div key={cat.categoryName} className="py-1.5 flex justify-between">
                          <span className="text-[#CBD5E1]">{cat.categoryName}</span>
                          <span className="font-mono text-white tabular-nums">{cat.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Complete 39-Set Breakdown Table */}
              <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
                <h3 className="font-display text-lg font-semibold text-white mb-3">
                  Complete Official Set Sequence ({validationReport.playersPerSet.length} Sets)
                </h3>
                <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1F2B38] text-[#94A3B8]">
                        <th className="py-2 pr-3">Set #</th>
                        <th className="py-2 px-3">Set Code</th>
                        <th className="py-2 px-3">Official Category</th>
                        <th className="py-2 px-3">Serial Range</th>
                        <th className="py-2 pl-3 text-right">Players</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2B38]">
                      {validationReport.playersPerSet.map((s) => (
                        <tr key={`${s.setNumber}-${s.setCode}`}>
                          <td className="py-2 pr-3 font-mono text-white tabular-nums">
                            Set {s.setNumber}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold text-[#D4AF37]">
                            {s.setCode}
                          </td>
                          <td className="py-2 px-3 text-[#CBD5E1]">{s.categoryName}</td>
                          <td className="py-2 px-3 font-mono text-[#94A3B8] tabular-nums">
                            #{s.startSerial} – #{s.endSerial}
                          </td>
                          <td className="py-2 pl-3 text-right font-mono font-semibold text-[#22C55E] tabular-nums">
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
