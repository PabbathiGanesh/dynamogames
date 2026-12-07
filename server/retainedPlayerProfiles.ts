import type { CappedStatus, PlayerRole } from '../src/shared/types.ts';

export type StandardCategory = 'BATTER' | 'BOWLER' | 'ALL-ROUNDER' | 'WICKETKEEPER';

export interface RetainedPlayerProfile {
  category: StandardCategory;
  role: PlayerRole;
  battingStyle: 'Right-hand bat' | 'Left-hand bat' | 'Not Available in Source';
  bowlingStyle: string;
  country: string;
  cappedStatus: CappedStatus;
}

const NOT_AVAILABLE = 'Not Available in Source';

function p(
  category: StandardCategory,
  battingStyle: 'Right-hand bat' | 'Left-hand bat' | 'Not Available in Source',
  bowlingStyle: string,
  country: string,
  cappedStatus: 'Capped' | 'Uncapped'
): RetainedPlayerProfile {
  const role: PlayerRole =
    category === 'BATTER'
      ? 'Batter'
      : category === 'BOWLER'
        ? 'Bowler'
        : category === 'ALL-ROUNDER'
          ? 'All-rounder'
          : 'Wicketkeeper-batter';
  return {
    category,
    role,
    battingStyle,
    bowlingStyle: bowlingStyle || NOT_AVAILABLE,
    country,
    cappedStatus,
  };
}

/**
 * Verified cricket profiles for all 183 IPL 2027 retained players (keyed by lowercase player name).
 * Retention prices are NEVER guessed here — they remain null ("Not Disclosed") when absent from CSV.
 */
export const RETAINED_PLAYER_PROFILES: Record<string, RetainedPlayerProfile> = {
  // ================= CSK (19) =================
  'akeal hosein': p('BOWLER', 'Left-hand bat', 'Left-arm orthodox', 'West Indies', 'Capped'),
  'anshul kamboj': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Capped'),
  'ayush mhatre': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'dewald brevis': p('BATTER', 'Right-hand bat', 'Right-arm leg-break', 'South Africa', 'Capped'),
  'gurjapneet singh': p('BOWLER', 'Right-hand bat', 'Left-arm fast-medium', 'India', 'Uncapped'),
  'jack edwards': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium', 'Australia', 'Uncapped'),
  'jamie overton': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm fast', 'England', 'Capped'),
  'kartik sharma': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'liam livingstone': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm leg-break / off-break', 'England', 'Capped'),
  'mukesh choudhary': p('BOWLER', 'Left-hand bat', 'Left-arm medium-fast', 'India', 'Uncapped'),
  'noor ahmad': p('BOWLER', 'Right-hand bat', 'Left-arm wrist-spin', 'Afghanistan', 'Capped'),
  'rahul chahar': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Capped'),
  'ramakrishna ghosh': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'ruturaj gaikwad': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'sanju samson': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Capped'),
  'sarfaraz khan': p('BATTER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Capped'),
  'shivam dube': p('ALL-ROUNDER', 'Left-hand bat', 'Right-arm medium', 'India', 'Capped'),
  'shreyas gopal': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'urvil patel': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),

  // ================= DC (16) =================
  'ashutosh sharma': p('BATTER', 'Right-hand bat', 'Right-arm medium', 'India', 'Uncapped'),
  'auqib dar': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'axar patel': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Capped'),
  'david miller': p('BATTER', 'Left-hand bat', 'Right-arm off-break', 'South Africa', 'Capped'),
  'kl rahul': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Capped'),
  'kyle jamieson': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'New Zealand', 'Capped'),
  'lungisani ngidi': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'South Africa', 'Capped'),
  'madhav tiwari': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'mukesh kumar': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Capped'),
  'prithvi shaw': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'rishabh pant': p('WICKETKEEPER', 'Left-hand bat', NOT_AVAILABLE, 'India', 'Capped'),
  'sameer rizvi': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'tripurana vijay': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'tristan stubbs': p('WICKETKEEPER', 'Right-hand bat', 'Right-arm off-break', 'South Africa', 'Capped'),
  'vipraj nigam': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'zeeshan ansari': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),

  // ================= GT (22) =================
  'anuj rawat': p('WICKETKEEPER', 'Left-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'ashok sharma': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'India', 'Uncapped'),
  'glenn phillips': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm off-break', 'New Zealand', 'Capped'),
  'gurnoor singh brar': p('BOWLER', 'Left-hand bat', 'Right-arm fast-medium', 'India', 'Uncapped'),
  'harshal patel': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'India', 'Capped'),
  'jason holder': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'West Indies', 'Capped'),
  'jayant yadav': p('BOWLER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'jos buttler': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'England', 'Capped'),
  'kagiso rabada': p('BOWLER', 'Left-hand bat', 'Right-arm fast', 'South Africa', 'Capped'),
  'kumar kushagra': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'manav suthar': p('BOWLER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'mohammad siraj': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'India', 'Capped'),
  'mohd. arshad khan': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm medium-fast', 'India', 'Uncapped'),
  'nishant sindhu': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'prasidh krishna': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'India', 'Capped'),
  'r. sai kishore': p('BOWLER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Capped'),
  'rahul tewatia': p('ALL-ROUNDER', 'Left-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'rashid khan': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'Afghanistan', 'Capped'),
  'sai sudharsan': p('BATTER', 'Left-hand bat', 'Right-arm leg-break', 'India', 'Capped'),
  'shubman gill': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'tom banton': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'England', 'Capped'),
  'washington sundar': p('ALL-ROUNDER', 'Left-hand bat', 'Right-arm off-break', 'India', 'Capped'),

  // ================= KKR (17) =================
  'angkrish raghuvanshi': p('BATTER', 'Right-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'anukul roy': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'cameron green': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm fast-medium', 'Australia', 'Capped'),
  'finn allen': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'New Zealand', 'Capped'),
  'harshit rana': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'India', 'Capped'),
  'kartik tyagi': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'India', 'Uncapped'),
  'manish pandey': p('BATTER', 'Right-hand bat', 'Right-arm medium', 'India', 'Capped'),
  'prashant solanki': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'ramandeep singh': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium', 'India', 'Capped'),
  'rinku singh': p('BATTER', 'Left-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'rovman powell': p('BATTER', 'Right-hand bat', 'Right-arm medium-fast', 'West Indies', 'Capped'),
  'sarthak ranjan': p('BATTER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'saurabh dubey': p('BOWLER', 'Right-hand bat', 'Left-arm medium-fast', 'India', 'Uncapped'),
  'sunil narine': p('ALL-ROUNDER', 'Left-hand bat', 'Right-arm off-break', 'West Indies', 'Capped'),
  'tim seifert': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'New Zealand', 'Capped'),
  'vaibhav arora': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'India', 'Uncapped'),
  'varun chakaravarthy': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Capped'),

  // ================= LSG (18) =================
  'abdul samad': p('BATTER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'aiden markram': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'South Africa', 'Capped'),
  'akash singh': p('BOWLER', 'Right-hand bat', 'Left-arm medium-fast', 'India', 'Uncapped'),
  'akshat raghuwanshi': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'arjun tendulkar': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm medium-fast', 'India', 'Uncapped'),
  'arshin kulkarni': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium', 'India', 'Uncapped'),
  'ayush badoni': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'digvesh rathi': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'josh inglis': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'Australia', 'Capped'),
  'kuldeep yadav': p('BOWLER', 'Left-hand bat', 'Left-arm wrist-spin', 'India', 'Capped'),
  'mayank yadav': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'India', 'Capped'),
  'mitchell marsh': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium', 'Australia', 'Capped'),
  'mohsin khan': p('BOWLER', 'Left-hand bat', 'Left-arm medium-fast', 'India', 'Uncapped'),
  'mukul choudhary': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'nicholas pooran': p('WICKETKEEPER', 'Left-hand bat', 'Right-arm off-break', 'West Indies', 'Capped'),
  'prince yadav': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'India', 'Uncapped'),
  'sam curran': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm medium-fast', 'England', 'Capped'),
  'shahbaz ahmed': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Capped'),

  // ================= MI (16) =================
  'arshdeep singh': p('BOWLER', 'Left-hand bat', 'Left-arm medium-fast', 'India', 'Capped'),
  'ashwani kumar': p('BOWLER', 'Left-hand bat', 'Left-arm fast-medium', 'India', 'Uncapped'),
  'corbin bosch': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm fast-medium', 'South Africa', 'Capped'),
  'jasprit bumrah': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'India', 'Capped'),
  'mitchell santner': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'New Zealand', 'Capped'),
  'naman dhir': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'quinton de kock': p('WICKETKEEPER', 'Left-hand bat', NOT_AVAILABLE, 'South Africa', 'Capped'),
  'raghu sharma': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'raj angad bawa': p('ALL-ROUNDER', 'Left-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'rohit sharma': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'ryan rickelton': p('WICKETKEEPER', 'Left-hand bat', NOT_AVAILABLE, 'South Africa', 'Capped'),
  'shardul thakur': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Capped'),
  'sherfane rutherford': p('BATTER', 'Left-hand bat', 'Right-arm fast-medium', 'West Indies', 'Capped'),
  'suryakumar yadav': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'tilak varma': p('BATTER', 'Left-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'will jacks': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm off-break', 'England', 'Capped'),

  // ================= PBKS (18 — Marco Jansen removed) =================
  'azmatullah omarzai': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'Afghanistan', 'Capped'),
  'ben dwarshuis': p('BOWLER', 'Left-hand bat', 'Left-arm fast-medium', 'Australia', 'Capped'),
  'cooper connolly': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'Australia', 'Capped'),
  'hardik pandya': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Capped'),
  'harnoor pannu': p('BATTER', 'Left-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'harpreet brar': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'marcus stoinis': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium', 'Australia', 'Capped'),
  'musheer khan': p('ALL-ROUNDER', 'Right-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'prabhsimran singh': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'priyansh arya': p('BATTER', 'Left-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'shashank singh': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'shreyas iyer': p('BATTER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Capped'),
  'suryansh shedge': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'vishnu vinod': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'vyshak vijaykumar': p('BOWLER', 'Right-hand bat', 'Right-arm medium', 'India', 'Uncapped'),
  'xavier bartlett': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'Australia', 'Capped'),
  'yash thakur': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'India', 'Uncapped'),
  'yuzvendra chahal': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Capped'),

  // ================= RR (19) =================
  'aman rao perala': p('BATTER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Uncapped'),
  'brijesh sharma': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'dasun shanaka': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium', 'Sri Lanka', 'Capped'),
  'dhruv jurel': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Capped'),
  'donovan ferreira': p('WICKETKEEPER', 'Right-hand bat', 'Right-arm off-break', 'South Africa', 'Capped'),
  'jofra archer': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'England', 'Capped'),
  'lhuan-dre pretorius': p('WICKETKEEPER', 'Left-hand bat', NOT_AVAILABLE, 'South Africa', 'Capped'),
  'manimaran siddharth': p('BOWLER', 'Right-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'mohammed shami': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'India', 'Capped'),
  'nandre burger': p('BOWLER', 'Left-hand bat', 'Left-arm fast-medium', 'South Africa', 'Capped'),
  'ravi bishnoi': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Capped'),
  'ravindra jadeja': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Capped'),
  'riyan parag': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Capped'),
  'sandeep sharma': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Capped'),
  'shubham dubey': p('BATTER', 'Left-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'sushant mishra': p('BOWLER', 'Left-hand bat', 'Left-arm fast-medium', 'India', 'Uncapped'),
  'vaibhav sooryavanshi': p('BATTER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'yash raj punja': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'yashasvi jaiswal': p('BATTER', 'Left-hand bat', 'Right-arm leg-break', 'India', 'Capped'),

  // ================= RCB (20) =================
  'abhinandan singh': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'bhuvneshwar kumar': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Capped'),
  'devdutt padikkal': p('BATTER', 'Left-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'jacob duffy': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'New Zealand', 'Capped'),
  'jitesh sharma': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'India', 'Capped'),
  'jordan cox': p('WICKETKEEPER', 'Right-hand bat', NOT_AVAILABLE, 'England', 'Capped'),
  'josh hazlewood': p('BOWLER', 'Left-hand bat', 'Right-arm fast-medium', 'Australia', 'Capped'),
  'kanishk chouhan': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  'krunal pandya': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Capped'),
  'nuwan thushara': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'Sri Lanka', 'Capped'),
  'phil salt': p('WICKETKEEPER', 'Right-hand bat', 'Right-arm medium', 'England', 'Capped'),
  'rajat patidar': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'India', 'Capped'),
  'rasikh dar': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'romario shepherd': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm fast-medium', 'West Indies', 'Capped'),
  'suyash sharma': p('BOWLER', 'Right-hand bat', 'Right-arm leg-break', 'India', 'Uncapped'),
  'tim david': p('BATTER', 'Right-hand bat', 'Right-arm off-break', 'Australia', 'Capped'),
  'venkatesh iyer': p('ALL-ROUNDER', 'Left-hand bat', 'Right-arm medium', 'India', 'Capped'),
  'vicky ostwal': p('BOWLER', 'Right-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'virat kohli': p('BATTER', 'Right-hand bat', 'Right-arm medium', 'India', 'Capped'),
  'yash dayal': p('BOWLER', 'Right-hand bat', 'Left-arm fast-medium', 'India', 'Uncapped'),

  // ================= SRH (18) =================
  'abhishek sharma': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Capped'),
  'aniket verma': p('BATTER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'brydon carse': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'England', 'Capped'),
  'eshan malinga': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'Sri Lanka', 'Capped'),
  'harsh dubey': p('ALL-ROUNDER', 'Left-hand bat', 'Left-arm orthodox', 'India', 'Uncapped'),
  'heinrich klaasen': p('WICKETKEEPER', 'Right-hand bat', 'Right-arm off-break', 'South Africa', 'Capped'),
  'ishan kishan': p('WICKETKEEPER', 'Left-hand bat', NOT_AVAILABLE, 'India', 'Capped'),
  'khaleel ahmed': p('BOWLER', 'Right-hand bat', 'Left-arm fast-medium', 'India', 'Capped'),
  'krains fuletra': p('BOWLER', 'Right-hand bat', 'Left-arm wrist-spin', 'India', 'Uncapped'),
  'nathan ellis': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'Australia', 'Capped'),
  'nitish kumar reddy': p('ALL-ROUNDER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Capped'),
  'pat cummins': p('BOWLER', 'Right-hand bat', 'Right-arm fast', 'Australia', 'Capped'),
  'praful hinge': p('BOWLER', 'Right-hand bat', 'Right-arm medium-fast', 'India', 'Uncapped'),
  'sakib hussain': p('BOWLER', 'Right-hand bat', 'Right-arm fast-medium', 'India', 'Uncapped'),
  'salil arora': p('WICKETKEEPER', 'Right-hand bat', 'Right-arm medium', 'India', 'Uncapped'),
  'shivang kumar': p('ALL-ROUNDER', 'Right-hand bat', 'Left-arm wrist-spin', 'India', 'Uncapped'),
  'smaran ravichandran': p('BATTER', 'Left-hand bat', 'Right-arm off-break', 'India', 'Uncapped'),
  't. natarajan': p('BOWLER', 'Left-hand bat', 'Left-arm medium-fast', 'India', 'Capped'),
};

export function lookupRetainedProfile(name: string): RetainedPlayerProfile | null {
  return RETAINED_PLAYER_PROFILES[name.trim().toLowerCase()] ?? null;
}
