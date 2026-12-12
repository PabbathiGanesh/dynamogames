import type {
  CompletedAuctionDetail,
  FranchiseCode,
  Player,
  PlayerAuctionStatus,
  PlayerRole,
} from '../src/shared/types.ts';
import { getHeldSlotShortNote } from '../src/shared/types.ts';

const VALID_ROLES: PlayerRole[] = [
  'Batter',
  'Bowler',
  'All-rounder',
  'Wicketkeeper-batter',
  'Not Specified',
];

const VALID_FRANCHISES: FranchiseCode[] = [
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

const VALID_STATUSES: PlayerAuctionStatus[] = [
  'AVAILABLE',
  'RETAINED',
  'WITHDRAWN',
  'SOLD',
  'UNSOLD',
];

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Prevent CSV formula injection when opened in spreadsheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function playersToCsv(players: Player[]): string {
  const headers = [
    'id',
    'serial_number',
    'set_number',
    'set_code',
    'category_name',
    'name',
    'country',
    'is_overseas',
    'state_association',
    'dob',
    'age',
    'role',
    'official_specialism',
    'batting_style',
    'bowling_style',
    'capped_status',
    'base_price_lakhs',
    'base_price_crore',
    'status',
    'previous_franchise',
    'retained_franchise',
    'retained_price_lakhs',
    'traded_player',
    'auction_set',
    'batting_rating',
    'bowling_rating',
    'fielding_rating',
    'data_source',
    'image_url',
    'notes',
  ];
  const lines = [headers.join(',')];
  for (const p of players) {
    lines.push(
      [
        p.id,
        p.serialNumber ?? '',
        p.setNumber ?? '',
        p.setCode ?? '',
        p.categoryName ?? '',
        p.name,
        p.country,
        p.isOverseas ? 'true' : 'false',
        p.stateAssociation ?? '',
        p.dob ?? '',
        p.age ?? '',
        p.role,
        p.officialSpecialism ?? '',
        p.battingStyle,
        p.bowlingStyle,
        p.cappedStatus,
        p.basePriceLakhs > 0 ? p.basePriceLakhs : '',
        p.basePriceLakhs > 0 ? (p.basePriceLakhs / 100).toFixed(2) : '',
        p.status,
        p.previousFranchise ?? '',
        p.retainedFranchise ?? '',
        p.retainedPriceLakhs ?? '',
        p.tradedPlayer ? 'true' : 'false',
        p.auctionSet,
        p.battingRating,
        p.bowlingRating,
        p.fieldingRating,
        p.dataSource,
        p.imageUrl,
        p.notes ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function parseCsvLines(csvText: string): string[][] {
  // Strip UTF-8 BOM if present
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
        if (ch === '\r') i++;
        row.push(cell.trim());
        if (row.some((v) => v.length > 0)) {
          rows.push(row);
        }
        row = [];
        cell = '';
      } else if (ch === '\r') {
        row.push(cell.trim());
        if (row.some((v) => v.length > 0)) {
          rows.push(row);
        }
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((v) => v.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

export interface ParsedCsvPlayerRow {
  rowNumber: number;
  player: Partial<Player> & { name: string; role: PlayerRole; country: string };
}

export function normalizePlayerKey(name: string, country: string): string {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  const c = country.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${n}::${c}`;
}

export function parsePlayersCsv(csvText: string): {
  rows: ParsedCsvPlayerRow[];
  errors: Array<{ row: number; message: string }>;
  totalRowsProcessed: number;
} {
  const lines = parseCsvLines(csvText);
  if (lines.length < 2) {
    return {
      rows: [],
      errors: [
        {
          row: 1,
          message:
            'CSV must include a header row (e.g. name,country,role,base_price_lakhs,status) and at least one player row.',
        },
      ],
      totalRowsProcessed: 0,
    };
  }

  const headerMap = new Map<string, number>();
  lines[0].forEach((h, idx) => {
    headerMap.set(h.toLowerCase().replace(/[^a-z0-9_]/g, '_'), idx);
  });

  const hasNameCol =
    headerMap.has('name') || headerMap.has('player_name') || headerMap.has('player');
  if (!hasNameCol) {
    return {
      rows: [],
      errors: [
        {
          row: 1,
          message:
            'Missing required "name" (or "player_name") column in CSV header.',
        },
      ],
      totalRowsProcessed: 0,
    };
  }

  const getCol = (row: string[], keys: string[]): string => {
    for (const k of keys) {
      const idx = headerMap.get(k);
      if (idx !== undefined && row[idx] !== undefined) {
        return row[idx].trim();
      }
    }
    return '';
  };

  const parsed: ParsedCsvPlayerRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];
  const maxRows = Math.min(lines.length - 1, 1000);

  for (let r = 1; r <= maxRows; r++) {
    const row = lines[r];
    const rowNumber = r + 1;

    const name = getCol(row, ['name', 'player_name', 'player']);
    if (!name || name.length < 2) {
      errors.push({ row: rowNumber, message: 'Missing or too-short player name.' });
      continue;
    }

    const rawStatus = (getCol(row, ['status', 'auction_status']) || 'AVAILABLE').toUpperCase();
    if (!VALID_STATUSES.includes(rawStatus as PlayerAuctionStatus)) {
      errors.push({
        row: rowNumber,
        message: `Invalid auction status "${rawStatus}" for ${name}. Use AVAILABLE, RETAINED, or WITHDRAWN.`,
      });
      continue;
    }
    const status = rawStatus as PlayerAuctionStatus;

    const rawRole = getCol(row, ['role', 'player_role', 'specialism', 'official_specialism']);
    let matchedRole: PlayerRole | null = null;
    if (!rawRole) {
      matchedRole = status === 'RETAINED' ? 'Not Specified' : 'Batter';
    } else {
      const exact = VALID_ROLES.find((vr) => vr.toLowerCase() === rawRole.toLowerCase());
      if (exact) {
        matchedRole = exact;
      } else {
        const lower = rawRole.toLowerCase();
        if (
          lower === 'wk' ||
          lower === 'wk-batter' ||
          lower === 'wicketkeeper' ||
          lower === 'wicket-keeper' ||
          lower === 'wicketkeeper-batter' ||
          lower === 'keeper'
        ) {
          matchedRole = 'Wicketkeeper-batter';
        } else if (lower === 'all-rounder' || lower === 'allrounder' || lower === 'all rounder') {
          matchedRole = 'All-rounder';
        } else if (lower === 'bowler' || lower === 'fast bowler' || lower === 'spin bowler') {
          matchedRole = 'Bowler';
        } else if (lower === 'batter' || lower === 'batsman') {
          matchedRole = 'Batter';
        } else if (lower === 'not specified' || lower === 'unknown' || lower === 'n/a') {
          matchedRole = 'Not Specified';
        }
      }
    }

    if (!matchedRole) {
      errors.push({
        row: rowNumber,
        message: `Invalid role "${rawRole}" for ${name}. Use Batter, Bowler, All-rounder, Wicketkeeper-batter, or Not Specified.`,
      });
      continue;
    }

    const rawOverseas = getCol(row, ['is_overseas', 'overseas', 'player_type']);
    const isOverseas = rawOverseas
      ? ['true', '1', 'yes', 'overseas'].includes(rawOverseas.toLowerCase())
      : (getCol(row, ['country', 'nationality']) || 'India').toLowerCase() !== 'india';
    const country =
      getCol(row, ['country', 'nationality']) ||
      (isOverseas ? 'Overseas (Not Specified)' : 'India');

    const rawPriceStr = getCol(row, ['base_price_lakhs', 'base_price', 'reserve_price_rs_lakh']);
    let basePriceLakhs = status === 'RETAINED' ? 0 : 30;
    if (rawPriceStr) {
      const parsedPrice = Number(rawPriceStr);
      if (
        !Number.isFinite(parsedPrice) ||
        parsedPrice < (status === 'RETAINED' ? 0 : 20) ||
        parsedPrice > 3000
      ) {
        errors.push({
          row: rowNumber,
          message: `Invalid base price "${rawPriceStr}" for ${name}. Must be between 20 and 3000 lakhs.`,
        });
        continue;
      }
      basePriceLakhs = Math.round(parsedPrice);
    }

    const rawPrev = getCol(row, ['previous_franchise', 'prev_franchise', '2026_team', 'franchise']).toUpperCase();
    if (rawPrev && !VALID_FRANCHISES.includes(rawPrev as FranchiseCode)) {
      errors.push({
        row: rowNumber,
        message: `Unknown previous franchise "${rawPrev}" for ${name}. Use CSK, MI, RCB, KKR, SRH, RR, DC, PBKS, GT, or LSG.`,
      });
      continue;
    }
    const previousFranchise = rawPrev ? (rawPrev as FranchiseCode) : null;

    const rawRet = getCol(row, ['retained_franchise']).toUpperCase();
    if (rawRet && !VALID_FRANCHISES.includes(rawRet as FranchiseCode)) {
      errors.push({
        row: rowNumber,
        message: `Unknown retained franchise "${rawRet}" for ${name}.`,
      });
      continue;
    }
    const retainedFranchise =
      status === 'RETAINED' ? ((rawRet || previousFranchise || null) as FranchiseCode | null) : null;

    const rawRetPrice = getCol(row, ['retained_price_lakhs']);
    const retainedPriceLakhs =
      status === 'RETAINED' && rawRetPrice && Number.isFinite(Number(rawRetPrice)) && Number(rawRetPrice) > 0
        ? Math.max(20, Math.min(3000, Math.round(Number(rawRetPrice))))
        : null;

    const cappedRaw = getCol(row, ['capped_status', 'capped', 'c_u_a']).toLowerCase();
    const cappedStatus =
      cappedRaw === 'uncapped'
        ? 'Uncapped'
        : cappedRaw === 'associate'
          ? 'Associate'
          : cappedRaw === 'not specified'
            ? 'Not Specified'
            : cappedRaw === 'capped'
              ? 'Capped'
              : status === 'RETAINED'
                ? 'Not Specified'
                : 'Capped';

    const rawSerial = getCol(row, ['serial_number', 'list_sr_no', 'sr_no']);
    const serialNumber =
      rawSerial && Number.isFinite(Number(rawSerial)) ? Math.round(Number(rawSerial)) : null;
    const rawSetNum = getCol(row, ['set_number', 'set_no']);
    const setNumber =
      rawSetNum && Number.isFinite(Number(rawSetNum)) ? Math.round(Number(rawSetNum)) : null;
    const setCode = getCol(row, ['set_code', '2027_set']) || null;
    const categoryName = getCol(row, ['category_name']) || undefined;
    const tradedRaw = getCol(row, ['traded_player']).toLowerCase();

    parsed.push({
      rowNumber,
      player: {
        id: getCol(row, ['id']) || undefined,
        name,
        country,
        isOverseas,
        role: matchedRole,
        officialSpecialism: getCol(row, ['official_specialism', 'specialism']) || undefined,
        battingStyle: getCol(row, ['batting_style']) || (status === 'RETAINED' ? 'Not Specified' : 'RHB'),
        bowlingStyle: getCol(row, ['bowling_style']) || '',
        cappedStatus,
        basePriceLakhs,
        status,
        previousFranchise,
        retainedFranchise,
        retainedPriceLakhs,
        serialNumber,
        setNumber,
        setCode,
        categoryName,
        stateAssociation: getCol(row, ['state_association']) || null,
        dob: getCol(row, ['dob']) || null,
        age: Number(getCol(row, ['age'])) || null,
        tradedPlayer: ['true', '1', 'yes'].includes(tradedRaw),
        auctionSet:
          setCode ||
          getCol(row, ['auction_set']) ||
          (status === 'WITHDRAWN'
            ? 'Withdrawn'
            : status === 'RETAINED'
              ? 'Retained'
              : 'Imported Pool'),
        battingRating: Number(getCol(row, ['batting_rating'])) || 78,
        bowlingRating: Number(getCol(row, ['bowling_rating'])) || 55,
        fieldingRating: Number(getCol(row, ['fielding_rating'])) || 78,
        imageUrl: getCol(row, ['image_url']) || undefined,
        notes: getCol(row, ['notes', 'source_note']) || '',
        dataSource: 'CSV_IMPORT',
      },
    });
  }

  return { rows: parsed, errors, totalRowsProcessed: maxRows };
}

export interface ParsedFranchisePurseRow {
  rowNumber: number;
  code: FranchiseCode;
  initialPurseLakhs: number;
  notes?: string;
}

export function parseFranchisePursesCsv(csvText: string): {
  rows: ParsedFranchisePurseRow[];
  errors: Array<{ row: number; message: string }>;
  totalRowsProcessed: number;
} {
  const lines = parseCsvLines(csvText);
  if (lines.length < 2) {
    return {
      rows: [],
      errors: [
        {
          row: 1,
          message: 'CSV must contain a header row (e.g. franchise,purse_lakhs or franchise,purse_cr) and data rows.',
        },
      ],
      totalRowsProcessed: 0,
    };
  }

  const headerMap = new Map<string, number>();
  lines[0].forEach((h, idx) => {
    headerMap.set(h.toLowerCase().replace(/[^a-z0-9_]/g, '_'), idx);
  });

  const getCol = (row: string[], keys: string[]): string => {
    for (const k of keys) {
      const idx = headerMap.get(k);
      if (idx !== undefined && row[idx] !== undefined) {
        return row[idx].trim();
      }
    }
    return '';
  };

  const rows: ParsedFranchisePurseRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];

  for (let r = 1; r < lines.length; r++) {
    const row = lines[r];
    const rowNumber = r + 1;
    const rawCode = getCol(row, ['code', 'franchise', 'franchise_code', 'team']).toUpperCase();
    if (!VALID_FRANCHISES.includes(rawCode as FranchiseCode)) {
      errors.push({ row: rowNumber, message: `Unknown franchise code "${rawCode}".` });
      continue;
    }

    const rawLakhs = getCol(row, ['initial_purse_lakhs', 'purse_lakhs', 'remaining_purse_lakhs']);
    const rawCrore = getCol(row, ['purse_cr', 'purse_crore', 'remaining_purse_cr', 'remaining_purse_crore', 'purse']);

    let purseLakhs = NaN;
    if (rawLakhs) {
      purseLakhs = Math.round(Number(rawLakhs.replace(/[^0-9.]/g, '')));
    } else if (rawCrore) {
      const n = Number(rawCrore.replace(/[^0-9.]/g, ''));
      if (Number.isFinite(n)) {
        // Heuristic: <= 300 treated as Crores, > 300 treated as Lakhs
        purseLakhs = n <= 300 ? Math.round(n * 100) : Math.round(n);
      }
    }

    if (!Number.isFinite(purseLakhs) || purseLakhs < 100 || purseLakhs > 20000) {
      errors.push({
        row: rowNumber,
        message: `Invalid purse value for ${rawCode}. Provide lakhs (100–20000) or crore (1.00–200.00).`,
      });
      continue;
    }

    const notes = getCol(row, ['notes', 'source_note']) || undefined;
    rows.push({
      rowNumber,
      code: rawCode as FranchiseCode,
      initialPurseLakhs: purseLakhs,
      notes,
    });
  }

  return { rows, errors, totalRowsProcessed: lines.length - 1 };
}

export function completedAuctionToCsv(auction: CompletedAuctionDetail): string {
  const headers = [
    'Franchise Code',
    'Franchise Name',
    'Managed By',
    'Player Name',
    'Role',
    'Country',
    'Overseas',
    'Acquired Via',
    'Price (Lakhs INR)',
    'Price (Crore INR)',
    'Franchise Remaining Purse (Lakhs INR)',
    'Batting Rating',
    'Bowling Rating',
    'Fielding Rating',
    'Franchise Slot Note',
  ];

  const lines = [headers.join(',')];
  for (const franchise of Object.values(auction.franchises)) {
    const slotNote = getHeldSlotShortNote(franchise.heldSlots, franchise.heldSquadSlots) || '';
    for (const p of franchise.squad) {
      lines.push(
        [
          franchise.code,
          franchise.name,
          franchise.managerName,
          p.playerName,
          p.role,
          p.country,
          p.isOverseas ? 'Yes' : 'No',
          p.acquiredVia,
          p.purchasePriceLakhs !== null ? p.purchasePriceLakhs : 'Not Disclosed',
          p.purchasePriceLakhs !== null ? (p.purchasePriceLakhs / 100).toFixed(2) : 'Not Disclosed',
          franchise.remainingPurseLakhs,
          p.battingRating,
          p.bowlingRating,
          p.fieldingRating,
          slotNote,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  for (const u of auction.unsoldPlayers) {
    lines.push(
      [
        'UNSOLD',
        'Unsold Pool',
        '-',
        u.name,
        u.role,
        u.country,
        u.isOverseas ? 'Yes' : 'No',
        'UNSOLD',
        0,
        '0.00',
        0,
        u.battingRating,
        u.bowlingRating,
        u.fieldingRating,
        '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}
