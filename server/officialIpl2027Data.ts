import fs from 'fs';
import path from 'path';
import type {
  CappedStatus,
  FranchiseCode,
  Player,
  PlayerRole,
} from '../src/shared/types.ts';
import { ROLE_DEFAULT_IMAGES } from '../src/shared/types.ts';
import { parseCsvLines } from './csvUtils.ts';
import { lookupRetainedProfile } from './retainedPlayerProfiles.ts';

// Exact raw rows from uploaded PDF:
// TATA_IPL_2027_Auction_List_3rd_December_50dfb5ba.pdf (Pages 1–6, Serial 1–282, Sets 1–39)
const OFFICIAL_PDF_RAW_LINES: string[] = [
  // PAGE 1 (1 - 52)
  "1 1 BA1 Bevon Jacobs New Zealand 06/05/2002 24 BATTER RHB RIGHT ARM Medium Fast 16 0 Capped 200 Jacobs",
  "2 1 BA1 Daryl Mitchell New Zealand 20/05/1991 35 BATTER RHB RIGHT ARM Medium Fast 41 65 109 15 Capped 200 Mitchell",
  "3 1 BA1 Jake Fraser-McGurk Australia 11/04/2002 24 BATTER RHB 7 12 15 Capped 200 Fraser-McGurk",
  "4 1 BA1 Karun Nair India KSCA 06/12/1991 35 BATTER RHB RIGHT ARM Off Spin 10 2 86 DC 2 Capped 75 Nair",
  "5 1 BA1 Pathum Nissanka Sri Lanka 18/05/1998 28 BATTER RHB 19 82 97 10 DC 10 Capped 75 Nissanka",
  "6 1 BA1 Shimron Hetmyer West Indies 26/12/1996 30 BATTER LHB 16 59 90 94 RR 8 Capped 200 Hetmyer",
  "7 1 BA1 Sineth Jayawardena Sri Lanka 25/12/2004 22 BATTER LHB RIGHT ARM Off Spin 4 Capped 75 Jayawardena",
  "8 2 AL1 Ben Stokes England 04/06/1991 35 ALL-ROUNDER LHB RIGHT ARM Medium Fast 122 114 43 45 Capped 200 Stokes",
  "9 2 AL1 Deepak Hooda India RCA 19/04/1995 31 ALL-ROUNDER RHB RIGHT ARM Off Spin 10 21 125 Capped 75 Hooda",
  "10 2 AL1 Dian Forrester South Africa 07/06/2000 26 ALL-ROUNDER LHB RIGHT ARM Medium Fast 5 0 CSK 0 Capped 75 Forrester",
  "11 2 AL1 Duan Jansen South Africa 01/05/2000 26 ALL-ROUNDER RHB LEFT ARM Fast Medium 4 4 1 Capped 100 Jansen",
  "12 2 AL1 Nathan Smith New Zealand 15/07/1998 28 ALL-ROUNDER RHB RIGHT ARM Fast Medium 10 24 6 Capped 100 Smith",
  "13 2 AL1 Rachin Ravindra New Zealand 18/11/1999 27 ALL-ROUNDER LHB LEFT ARM Slow Orthodox 26 39 52 18 KKR 0 Capped 200 Ravindra",
  "14 2 AL1 Shamar Springer West Indies 26/11/1997 29 ALL-ROUNDER RHB RIGHT ARM Fast Medium 3 12 Capped 75 Springer",
  "15 2 AL1 Wanindu Hasaranga Sri Lanka 29/07/1997 29 ALL-ROUNDER RHB RIGHT ARM Leg Spin 4 71 101 37 LSG 0 Capped 200 Hasaranga",
  "16 3 WK1 Connor Esterhuizen South Africa 31/05/2001 25 WICKETKEEPER RHB 3 10 0 GT 0 Capped 75 Esterhuizen",
  "17 3 WK1 Kusal Mendis Sri Lanka 02/02/1995 32 WICKETKEEPER RHB 77 164 112 1 Capped 100 Mendis",
  "18 3 WK1 Rahul Tripathi India MACA 02/03/1991 36 WICKETKEEPER RHB 5 102 KKR 0 Capped 75 Tripathi",
  "19 3 WK1 Shai Hope West Indies 10/11/1993 33 WICKETKEEPER RHB 49 158 75 9 Capped 200 Hope",
  "20 4 FA1 Akash Deep India CAB 15/12/1996 30 BOWLER RHB RIGHT ARM Fast 12 14 KKR 0 Capped 100 Deep",
  "21 4 FA1 Anrich Nortje South Africa 16/11/1993 33 BOWLER RHB RIGHT ARM Fast 22 22 47 49 LSG 1 Capped 200 Nortje",
  "22 4 FA1 Avesh Khan India MPCA 13/12/1996 30 BOWLER RHB RIGHT ARM Fast 8 25 83 LSG 7 Capped 200 Khan",
  "23 4 FA1 Deepak Chahar India RCA 07/08/1992 34 BOWLER RHB RIGHT ARM Fast 13 25 103 MI 8 Capped 200 Chahar",
  "24 4 FA1 Jaydev Unadkat India SCA 18/10/1991 35 BOWLER RHB LEFT ARM Fast Medium 4 8 10 116 SRH 4 Capped 100 Unadkat",
  "25 4 FA1 Matheesha Pathirana Sri Lanka 18/12/2002 24 BOWLER RHB RIGHT ARM Fast 12 28 33 KKR 1 Capped 200 Pathirana",
  "26 4 FA1 Trent Boult New Zealand 22/07/1989 37 BOWLER RHB LEFT ARM Fast 78 114 61 125 MI 5 Capped 200 Boult",
  "27 4 FA1 Tushar Deshpande India MCA 15/05/1995 31 BOWLER LHB RIGHT ARM Fast 2 53 RR 7 Capped 100 Deshpande",
  "28 5 SP1 Allah Mohammad Ghazanfar Afghanistan 20/03/2006 21 BOWLER RHB RIGHT ARM Off Spin 1 24 5 11 MI 11 Capped 150 Ghazanfar",
  "29 5 SP1 Arab Gul Afghanistan 01/09/2005 21 BOWLER RHB RIGHT ARM Leg Spin 2 Capped 75 Gul",
  "30 5 SP1 Maheesh Theekshana Sri Lanka 01/08/2000 26 BOWLER RHB RIGHT ARM Off Spin 2 62 89 38 Capped 100 Theekshana",
  "31 5 SP1 Mujeeb Ur Rahman Afghanistan 28/03/2001 26 BOWLER RHB RIGHT ARM Off Spin 1 75 70 20 Capped 200 Ur Rahman",
  "32 6 UBA1 Himmat Singh India DDCA 08/11/1996 30 BATTER RHB RIGHT ARM Off Spin 9 LSG 6 Uncapped 30 Singh",
  "33 6 UBA1 Mahipal Lomror India RCA 16/11/1999 27 BATTER LHB LEFT ARM Slow Orthodox 40 MI 0 Uncapped 40 Lomror",
  "34 6 UBA1 Nitish Rana India DDCA 27/12/1993 33 BATTER LHB RIGHT ARM Off Spin 129 DC 9 Uncapped 50 Rana",
  "35 6 UBA1 Pukhraj Mann India HPCA 07/06/2001 25 BATTER LHB RIGHT ARM Off Spin Uncapped 30 Mann",
  "36 6 UBA1 Sahil Parakh India MACA 07/06/2007 19 BATTER LHB RIGHT ARM Off Spin 4 DC 4 Uncapped 30 Parakh",
  "37 6 UBA1 Shahrukh Khan India TNCA 27/05/1995 31 BATTER RHB RIGHT ARM Off Spin 65 GT 9 Uncapped 30 Khan",
  "38 6 UBA1 Uday Saharan India PCA 08/09/2004 22 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Saharan",
  "39 6 UBA1 Yash Dhull India DDCA 11/11/2002 24 BATTER RHB RIGHT ARM Off Spin 4 Uncapped 30 Dhull",
  "40 7 UAL1 Khilan Patel India GUCA 26/11/2006 20 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Patel",
  "41 7 UAL1 Krish Bhagat India PCA 06/11/2004 22 ALL-ROUNDER RHB RIGHT ARM Fast Medium 3 MI 3 Uncapped 30 Bhagat",
  "42 7 UAL1 M Hemanth Reddy India ACA 28/10/2002 24 ALL-ROUNDER RHB RIGHT ARM Leg Spin Uncapped 30 Reddy",
  "43 7 UAL1 Manvanth Kumar India KSCA 11/01/2004 23 ALL-ROUNDER LHB RIGHT ARM Medium Fast 0 Uncapped 30 Kumar",
  "44 7 UAL1 Nehal Wadhera India HPCA 04/09/2000 26 ALL-ROUNDER LHB RIGHT ARM Leg Spin 44 PBKS 8 Uncapped 30 Wadhera",
  "45 7 UAL1 Prashant Veer India UPCA 24/11/2005 21 ALL-ROUNDER LHB LEFT ARM Slow Orthodox 6 CSK 6 Uncapped 30 Veer",
  "46 7 UAL1 Sukhdeep Singh Bajwa India PCA 11/11/2000 26 ALL-ROUNDER RHB RIGHT ARM Fast Medium Uncapped 30 Bajwa",
  "47 7 UAL1 Vikalp Tiwari India CSCSCA 24/09/2009 17 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Tiwari",
  "48 8 UWK1 Abishek Porel India CAB 17/10/2002 24 WICKETKEEPER LHB RIGHT ARM Off Spin 35 DC 4 Uncapped 40 Porel",
  "49 8 UWK1 Bipin Saurabh India BICA 20/11/1999 27 WICKETKEEPER RHB Uncapped 30 Saurabh",
  "50 8 UWK1 Mohammed Azharuddeen India KCA 22/03/1994 33 WICKETKEEPER RHB 0 Uncapped 30 Azharuddeen",
  "51 8 UWK1 Ravi Singh India RSPB 25/05/2001 25 WICKETKEEPER LHB 1 RR 1 Uncapped 30 Singh",
  "52 8 UWK1 SDNV Prasad India ACA 01/11/2003 23 WICKETKEEPER LHB Uncapped 30 Prasad",

  // PAGE 2 (53 - 104)
  "53 8 UWK1 Siddharth Joon India DDCA 11/08/2006 20 WICKETKEEPER LHB Uncapped 30 Joon",
  "54 8 UWK1 Tejasvi Dahiya India DDCA 18/04/2002 24 WICKETKEEPER RHB RIGHT ARM Off Spin 2 KKR 2 Uncapped 30 Dahiya",
  "55 8 UWK1 Yash Dalal India HCA 20/07/2005 21 WICKETKEEPER RHB Uncapped 30 Dalal",
  "56 9 UFA1 Abhilash Shetty India KSCA 06/06/1998 28 BOWLER LHB LEFT ARM Fast Uncapped 30 Shetty",
  "57 9 UFA1 Mohammed Izhar India BICA 01/01/2004 23 BOWLER RHB LEFT ARM Fast Uncapped 30 Izhar",
  "58 9 UFA1 Money Grewal India DDCA 04/10/2000 26 BOWLER RHB RIGHT ARM Fast Uncapped 30 Grewal",
  "59 9 UFA1 Naman Tiwari India UPCA 08/11/2005 21 BOWLER LHB LEFT ARM Fast 0 LSG 0 Uncapped 30 Tiwari",
  "60 9 UFA1 Onkar Tarmale India MCA 22/08/2002 24 BOWLER RHB RIGHT ARM Fast 0 SRH 0 Uncapped 30 Tarmale",
  "61 9 UFA1 Pratyush Kumar India JSCA 10/09/2007 19 BOWLER RHB RIGHT ARM Fast Uncapped 30 Kumar",
  "62 9 UFA1 Raj Limbani India BCA 02/02/2005 22 BOWLER LHB RIGHT ARM Fast Uncapped 30 Limbani",
  "63 9 UFA1 Satyanarayana Raju India ACA 10/07/1999 27 BOWLER RHB RIGHT ARM Medium Fast 2 Uncapped 30 Raju",
  "64 10 USP1 Badal Rawat India CAP 10/01/2009 18 BOWLER RHB LEFT ARM Unorthodox Uncapped 30 Rawat",
  "65 10 USP1 Bailapudi Yeswanth India ACA 19/03/2005 22 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Yeswanth",
  "66 10 USP1 Gurdeep Singh Sodhi India VCA 23/11/2000 26 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Sodhi",
  "67 10 USP1 Kartik Chadha India PCA 08/01/2004 23 BOWLER LHB RIGHT ARM Leg Spin Uncapped 30 Chadha",
  "68 10 USP1 Kumar Kartikeya India MPCA 26/12/1997 29 BOWLER RHB LEFT ARM Slow Orthodox 16 Uncapped 30 Kartikeya",
  "69 10 USP1 Mayank Markande India PCA 11/11/1997 29 BOWLER RHB RIGHT ARM Leg Spin 40 MI 3 Uncapped 30 Markande",
  "70 10 USP1 Satvik Deswal India CAP 23/03/2007 20 BOWLER RHB LEFT ARM Unorthodox 0 RCB 0 Uncapped 30 Deswal",
  "71 10 USP1 Shivam Shukla India MPCA 11/12/1995 31 BOWLER RHB RIGHT ARM Leg Spin 0 Uncapped 30 Shukla",
  "72 11 AL2 Dan Lawrence England 12/07/1997 29 ALL-ROUNDER RHB RIGHT ARM Off Spin 17 Capped 200 Lawrence",
  "73 11 AL2 James Coles England 02/04/2004 22 ALL-ROUNDER RHB LEFT ARM Slow Orthodox 4 Capped 75 Coles",
  "74 11 AL2 Keemo Paul West Indies 21/02/1998 29 ALL-ROUNDER RHB RIGHT ARM Fast Medium 3 33 26 8 Capped 150 Paul",
  "75 11 AL2 Michael Bracewell New Zealand 14/02/1991 36 ALL-ROUNDER LHB RIGHT ARM Off Spin 10 50 52 5 Capped 200 Bracewell",
  "76 11 AL2 Nikhil Chaudhary Australia 04/05/1996 30 ALL-ROUNDER RHB RIGHT ARM Leg Spin 8 Capped 100 Chaudhary",
  "77 11 AL2 Tom Curran England 12/03/1995 32 ALL-ROUNDER RHB RIGHT ARM Fast 2 28 30 13 Capped 200 Curran",
  "78 11 AL2 Wiaan Mulder South Africa 19/02/1998 29 ALL-ROUNDER RHB RIGHT ARM Medium Fast 29 30 15 1 Capped 200 Mulder",
  "79 11 AL2 Will Sutherland Australia 27/10/1999 27 ALL-ROUNDER RHB RIGHT ARM Fast 2 Capped 75 Sutherland",
  "80 12 FA2 Kuldeep Sen India MPCA 22/10/1996 30 BOWLER RHB RIGHT ARM Fast 1 12 RR 0 Capped 75 Sen",
  "81 12 FA2 Mahli Beardman Australia 31/08/2005 21 BOWLER RHB RIGHT ARM Fast 2 1 Capped 200 Beardman",
  "82 12 FA2 Riley Meredith Australia 21/06/1996 30 BOWLER RHB RIGHT ARM Fast 4 11 18 Capped 150 Meredith",
  "83 12 FA2 Shamar Joseph West Indies 31/08/1999 27 BOWLER LHB RIGHT ARM Fast 17 10 30 1 Capped 75 Joseph",
  "84 12 FA2 Shivam Mavi India UPCA 26/11/1998 28 BOWLER RHB RIGHT ARM Fast Medium 6 32 SRH 0 Capped 75 Mavi",
  "85 12 FA2 Sonny Baker England 13/03/2003 24 BOWLER RHB RIGHT ARM Fast 1 6 4 Capped 200 Baker",
  "86 12 FA2 Spencer Johnson Australia 16/12/1995 31 BOWLER LHB LEFT ARM Fast 10 13 12 CSK 3 Capped 200 Johnson",
  "87 12 FA2 Umran Malik India JKCA 22/11/1999 27 BOWLER RHB RIGHT ARM Fast 10 8 26 KKR 0 Capped 75 Malik",
  "88 13 UBA2 Aaryavir Sehwag India DDCA 19/10/2007 19 BATTER RHB RIGHT ARM Leg Spin Uncapped 30 Sehwag",
  "89 13 UBA2 Abhinav Manohar India KSCA 16/09/1994 32 BATTER RHB RIGHT ARM Leg Spin 27 Uncapped 30 Manohar",
  "90 13 UBA2 Ashwin Hebbar India ACA 15/11/1995 31 BATTER RHB RIGHT ARM Medium Fast 0 Uncapped 30 Hebbar",
  "91 13 UBA2 Atharva Taide India VCA 26/04/2000 26 BATTER LHB LEFT ARM Slow Orthodox 10 Uncapped 30 Taide",
  "92 13 UBA2 Balasubramaniam Sachin India TNCA 30/08/2003 23 BATTER LHB RIGHT ARM Off Spin Uncapped 30 Sachin",
  "93 13 UBA2 Kodimela Himateja India HYCA 06/09/2001 25 BATTER LHB RIGHT ARM Off Spin Uncapped 30 Himateja",
  "94 13 UBA2 Shikhar Mohan India JSCA 18/05/2005 21 BATTER LHB LEFT ARM Slow Orthodox Uncapped 30 Mohan",
  "95 13 UBA2 Vihaan Malhotra India PCA 01/01/2007 20 BATTER LHB RIGHT ARM Off Spin 0 RCB 0 Uncapped 30 Malhotra",
  "96 14 UAL2 Emanjot Singh Chahal India PCA 17/08/2004 22 ALL-ROUNDER RHB LEFT ARM Slow Orthodox 0 RR 0 Uncapped 30 Chahal",
  "97 14 UAL2 Karan Lal India CAB 19/10/2000 26 ALL-ROUNDER RHB RIGHT ARM Off Spin Uncapped 30 Lal",
  "98 14 UAL2 Mangesh Yadav India MPCA 10/10/2002 24 ALL-ROUNDER LHB LEFT ARM Fast 0 RCB 0 Uncapped 30 Yadav",
  "99 14 UAL2 Md Kounain Quraishi India JSCA 29/09/2002 24 ALL-ROUNDER RHB RIGHT ARM Off Spin Uncapped 30 Quraishi",
  "100 14 UAL2 Nachiket Bhute India VCA 01/11/1999 27 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Bhute",
  "101 14 UAL2 Samant Jakhar India HCA 28/01/2004 23 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Jakhar",
  "102 14 UAL2 Sanvir Singh India PCA 12/10/1996 30 ALL-ROUNDER RHB RIGHT ARM Fast 6 Uncapped 30 Singh",
  "103 14 UAL2 Yudhvir Singh India JKCA 13/09/1997 29 ALL-ROUNDER RHB RIGHT ARM Fast 9 RR 0 Uncapped 30 Singh",
  "104 15 UWK2 Andries Gous USA 24/11/1993 33 WICKETKEEPER RHB Associate 50 Gous",

  // PAGE 3 (105 - 156)
  "105 15 UWK2 Aryan Juyal India UPCA 11/11/2001 25 WICKETKEEPER RHB 0 Uncapped 30 Juyal",
  "106 15 UWK2 Harvansh Pangalia India SCA 03/11/2006 20 WICKETKEEPER LHB Uncapped 30 Pangalia",
  "107 15 UWK2 Harvik Desai India SCA 04/10/1999 27 WICKETKEEPER RHB 0 Uncapped 30 Desai",
  "108 15 UWK2 Kunal Chandela India CAU 07/07/1994 32 WICKETKEEPER RHB RIGHT ARM Off Spin Uncapped 30 Chandela",
  "109 15 UWK2 Kunal Singh Rathore India RCA 09/10/2002 24 WICKETKEEPER LHB 1 Uncapped 30 Rathore",
  "110 15 UWK2 Robin Minz India JSCA 13/09/2002 24 WICKETKEEPER LHB 4 MI 2 Uncapped 30 Minz",
  "111 15 UWK2 Ruchit Ahir India SCA 28/10/2000 26 WICKETKEEPER RHB 0 MI 0 Uncapped 30 Ahir",
  "112 16 UFA2 Chetan Sakariya India SCA 28/02/1998 29 BOWLER LHB LEFT ARM Medium Fast 20 Uncapped 30 Sakariya",
  "113 16 UFA2 Harsh Raj India JSCA 09/11/2004 22 BOWLER RHB LEFT ARM Fast Uncapped 30 Raj",
  "114 16 UFA2 Ishant Sharma India DDCA 02/09/1988 38 BOWLER RHB RIGHT ARM Fast 117 GT 0 Uncapped 50 Sharma",
  "115 16 UFA2 M Nidheesh India KCA 05/09/1991 35 BOWLER RHB RIGHT ARM Fast 0 Uncapped 30 Nidheesh",
  "116 16 UFA2 Rishabh Rajput India UPCA 30/12/2004 22 BOWLER LHB LEFT ARM Fast Uncapped 30 Rajput",
  "117 16 UFA2 Safvan Patel India BCA 03/10/1998 28 BOWLER RHB LEFT ARM Medium Fast Uncapped 30 Patel",
  "118 16 UFA2 Simarjeet Singh India DDCA 17/01/1998 29 BOWLER RHB RIGHT ARM Fast 14 Uncapped 30 Singh",
  "119 16 UFA2 Vivek Shelar India MACA 11/03/2000 27 BOWLER RHB RIGHT ARM Fast Uncapped 30 Shelar",
  "120 17 USP2 Amit Kumar India JSCA 02/11/2002 24 BOWLER RHB RIGHT ARM Leg Spin 0 SRH 0 Uncapped 30 Kumar",
  "121 17 USP2 Jhathavedh Subramanyan India TNCA 16/09/1999 27 BOWLER RHB RIGHT ARM Leg Spin 0 Uncapped 30 Subramanyan",
  "122 17 USP2 Karthik B Nair India KCA 04/08/1996 30 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Nair",
  "123 17 USP2 Mohit Rathee India HCA 13/01/1999 28 BOWLER RHB RIGHT ARM Leg Spin 1 Uncapped 30 Rathee",
  "124 17 USP2 Rahul Bhutra India TNCA 30/03/2002 25 BOWLER LHB RIGHT ARM Leg Spin Uncapped 30 Bhutra",
  "125 17 USP2 Rohan Bhutra India TNCA 30/03/2002 25 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Bhutra",
  "126 17 USP2 Vignesh Puthur India KCA 02/03/2001 26 BOWLER RHB LEFT ARM Unorthodox 5 RR 0 Uncapped 30 Puthur",
  "127 17 USP2 Vishal Nishad India UPCA 01/04/2005 22 BOWLER RHB RIGHT ARM Leg Spin 0 PBKS 0 Uncapped 30 Nishad",
  "128 18 AL3 Daniel Sams Australia 27/10/1992 34 ALL-ROUNDER RHB LEFT ARM Fast 10 17 Capped 150 Sams",
  "129 18 AL3 David Wiese South Africa 18/05/1985 41 ALL-ROUNDER RHB RIGHT ARM Medium Fast 15 54 19 Capped 150 Wiese",
  "130 18 AL3 Matthew Forde West Indies 29/04/2002 24 ALL-ROUNDER RHB RIGHT ARM Fast 22 29 Capped 125 Forde",
  "131 18 AL3 Mohammad Nabi Afghanistan 01/01/1985 42 ALL-ROUNDER RHB RIGHT ARM Off Spin 3 181 155 24 Capped 100 Nabi",
  "132 18 AL3 Nqobani Mokoena South Africa 05/05/2006 20 ALL-ROUNDER RHB RIGHT ARM Fast 3 6 Capped 75 Mokoena",
  "133 18 AL3 Roston Chase West Indies 22/03/1992 35 ALL-ROUNDER RHB RIGHT ARM Off Spin 63 73 65 Capped 75 Chase",
  "134 19 FA3 Adam Milne New Zealand 13/04/1992 34 BOWLER RHB RIGHT ARM Fast 50 60 11 RR 1 Capped 200 Milne",
  "135 19 FA3 Blessing Muzarabani Zimbabwe 02/10/1996 30 BOWLER RHB RIGHT ARM Fast 21 65 100 2 KKR 2 Capped 75 Muzarabani",
  "136 19 FA3 Dilshan Madushanka Sri Lanka 18/09/2000 26 BOWLER RHB LEFT ARM Fast 2 36 22 1 SRH 1 Capped 75 Madushanka",
  "137 19 FA3 Fazalhaq Farooqi Afghanistan 22/09/2000 26 BOWLER RHB LEFT ARM Fast Medium 46 59 12 Capped 200 Farooqi",
  "138 19 FA3 Gerald Coetzee South Africa 02/10/2000 26 BOWLER RHB RIGHT ARM Fast 5 16 18 14 SRH 0 Capped 200 Coetzee",
  "139 19 FA3 Ottneil Baartman South Africa 18/03/1993 34 BOWLER RHB RIGHT ARM Fast Medium 6 21 Capped 100 Baartman",
  "140 19 FA3 Umesh Yadav India PCA 25/10/1987 39 BOWLER RHB RIGHT ARM Fast Medium 57 75 9 148 Capped 100 Yadav",
  "141 19 FA3 Will O'Rourke New Zealand 06/08/2001 25 BOWLER RHB RIGHT ARM Fast 14 20 7 3 Capped 200 O'Rourke",
  "142 20 UBA3 Ajay Mandal India CSCSCA 25/02/1996 31 BATTER LHB LEFT ARM Unorthodox 0 DC 0 Uncapped 30 Mandal",
  "143 20 UBA3 Aman Mokhade India VCA 16/01/2001 26 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Mokhade",
  "144 20 UBA3 Ankit Kumar India HCA 01/11/1997 29 BATTER RHB RIGHT ARM Medium Fast Uncapped 30 Kumar",
  "145 20 UBA3 Anmolpreet Singh India PCA 28/03/1998 29 BATTER RHB RIGHT ARM Off Spin 9 Uncapped 30 Singh",
  "146 20 UBA3 Jay Jain India MCA 31/01/2003 24 BATTER LHB RIGHT ARM Leg Spin Uncapped 30 Jain",
  "147 20 UBA3 Manan Vohra India UTCA 18/07/1993 33 BATTER RHB 56 Uncapped 30 Vohra",
  "148 20 UBA3 Paul Walter England 28/05/1994 32 BATTER LHB LEFT ARM Medium Fast Uncapped 50 Walter",
  "149 20 UBA3 Rahul Kumar India PCA 01/05/2007 19 BATTER LHB RIGHT ARM Off Spin Uncapped 30 Kumar",
  "150 21 UAL3 Arjun Rajput India PCA 25/09/2007 19 ALL-ROUNDER LHB RIGHT ARM Off Spin Uncapped 30 Rajput",
  "151 21 UAL3 Ayush Vartak India MCA 29/10/2004 22 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Vartak",
  "152 21 UAL3 Deepesh Devendran India TNCA 04/01/2008 19 ALL-ROUNDER RHB RIGHT ARM Fast Uncapped 30 Devendran",
  "153 21 UAL3 Kartik Yadav India UPCA 11/11/2006 20 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Yadav",
  "154 21 UAL3 Mohit Ulva India SCA 30/12/2007 19 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Ulva",
  "155 21 UAL3 R S Ambrish India TNCA 28/05/2007 19 ALL-ROUNDER LHB RIGHT ARM Medium Fast Uncapped 30 Ambrish",
  "156 21 UAL3 Tripuresh Singh India MPCA 13/04/2002 24 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Singh",

  // PAGE 4 (157 - 208)
  "157 21 UAL3 Varun Bisht India VCA 05/01/2004 23 ALL-ROUNDER RHB RIGHT ARM Off Spin Uncapped 30 Bisht",
  "158 22 UWK3 Abhishek Pathak India MPCA 17/02/1997 30 WICKETKEEPER RHB RIGHT ARM Off Spin Uncapped 30 Pathak",
  "159 22 UWK3 Aditya Raval India GCA 16/02/2005 22 WICKETKEEPER RHB Uncapped 30 Raval",
  "160 22 UWK3 Ashish Siwach India HCA 22/12/2006 20 WICKETKEEPER RHB Uncapped 30 Siwach",
  "161 22 UWK3 Athish SR India TNCA 17/07/2004 22 WICKETKEEPER LHB Uncapped 30 SR",
  "162 22 UWK3 Dinesh Bana India HCA 15/09/2004 22 WICKETKEEPER RHB Uncapped 30 Bana",
  "163 22 UWK3 Hardik Tamore India MCA 20/10/1997 29 WICKETKEEPER RHB Uncapped 30 Tamore",
  "164 22 UWK3 Rituraj Sharma India UPCA 27/11/2002 24 WICKETKEEPER LHB Uncapped 30 Sharma",
  "165 22 UWK3 Tushar Raheja India TNCA 07/02/2001 26 WICKETKEEPER LHB Uncapped 30 Raheja",
  "166 23 UFA3 Jakeem Pollard West Indies 26/02/2008 19 BOWLER LHB LEFT ARM Fast Uncapped 40 Pollard",
  "167 23 UFA3 KM Asif India KCA 24/07/1993 33 BOWLER RHB RIGHT ARM Fast Medium 7 Uncapped 30 Asif",
  "168 23 UFA3 Kuldip Yadav India CAM 15/10/1996 30 BOWLER LHB LEFT ARM Medium Fast 3 CSK 0 Uncapped 30 Yadav",
  "169 23 UFA3 Navpreet Singh India PCA 18/03/2002 25 BOWLER RHB RIGHT ARM Fast Uncapped 30 Singh",
  "170 23 UFA3 Pranav Ragavendra India TNCA 25/02/2008 19 BOWLER RHB RIGHT ARM Fast Uncapped 30 Ragavendra",
  "171 23 UFA3 Sahil Bhaskar India PCA 30/08/2004 22 BOWLER RHB RIGHT ARM Fast Uncapped 30 Bhaskar",
  "172 23 UFA3 Sayan Ghosh India CAB 16/09/1992 34 BOWLER RHB RIGHT ARM Fast Medium 0 Uncapped 30 Ghosh",
  "173 23 UFA3 Tom Balkin Australia 08/01/2004 23 BOWLER RHB RIGHT ARM Fast Uncapped 30 Balkin",
  "174 24 USP3 Aniket Rahal India CAU 30/12/2003 23 BOWLER RHB LEFT ARM Unorthodox Uncapped 30 Rahal",
  "175 24 USP3 Jassinder Singh India PCA 14/12/1996 30 BOWLER RHB RIGHT ARM Off Spin Uncapped 30 Singh",
  "176 24 USP3 Jikku Bright India KCA 16/01/1997 30 BOWLER RHB RIGHT ARM Off Spin Uncapped 30 Bright",
  "177 24 USP3 Jishan Adil India CAP 02/09/2000 26 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Adil",
  "178 24 USP3 Khairullah Nikmal Afghanistan 20/03/2008 19 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Nikmal",
  "179 24 USP3 Mayur Patel India MPCA 01/01/2002 25 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Patel",
  "180 24 USP3 Ramesh Kumar India PCA 01/01/1999 28 BOWLER LHB LEFT ARM Slow Orthodox 0 Uncapped 30 Kumar",
  "181 24 USP3 Tejpreet Singh India PCA 11/08/2000 26 BOWLER RHB RIGHT ARM Leg Spin Uncapped 30 Singh",
  "182 25 AL4 Chris Green Australia 01/10/1993 33 ALL-ROUNDER RHB RIGHT ARM Off Spin 1 1 Capped 75 Green",
  "183 25 AL4 Dunith Wellalage Sri Lanka 09/01/2003 24 ALL-ROUNDER LHB LEFT ARM Slow Orthodox 1 41 19 Capped 100 Wellalage",
  "184 25 AL4 Eathan Bosch South Africa 27/04/1998 28 ALL-ROUNDER RHB RIGHT ARM Fast Medium 3 4 Capped 75 Bosch",
  "185 25 AL4 Jason Smith South Africa 11/10/1994 32 ALL-ROUNDER RHB RIGHT ARM Medium Fast 6 11 Capped 75 Smith",
  "186 25 AL4 Zak Foulkes New Zealand 05/06/2002 24 ALL-ROUNDER RHB RIGHT ARM Fast Medium 6 9 22 0 CSK 0 Capped 100 Foulkes",
  "187 26 FA4 Billy Stanlake Australia 04/11/1994 32 BOWLER LHB RIGHT ARM Fast 9 20 6 Capped 125 Stanlake",
  "188 26 FA4 Dushmantha Chameera Sri Lanka 11/01/1992 35 BOWLER RHB RIGHT ARM Fast 12 61 83 20 DC 1 Capped 100 Chameera",
  "189 26 FA4 Kwena Maphaka South Africa 08/04/2006 20 BOWLER LHB LEFT ARM Fast 2 5 22 4 RR 0 Capped 75 Maphaka",
  "190 26 FA4 Lizaad Williams South Africa 01/10/1993 33 BOWLER LHB RIGHT ARM Fast 2 10 20 2 Capped 75 Williams",
  "191 26 FA4 Matthew Fisher New Zealand 10/11/1999 27 BOWLER RHB RIGHT ARM Fast Medium 1 7 3 Capped 100 Fisher",
  "192 27 UBA4 Aarya Desai India GUCA 03/04/2003 23 BATTER LHB RIGHT ARM Off Spin 0 Uncapped 30 Desai",
  "193 27 UBA4 Adarsh Singh India UPCA 03/12/2005 21 BATTER RHB Uncapped 30 Singh",
  "194 27 UBA4 Danish Malewar India VCA 08/10/2003 23 BATTER RHB RIGHT ARM Leg Spin 2 MI 2 Uncapped 30 Malewar",
  "195 27 UBA4 Parth Choudhary India MPCA 15/03/2005 22 BATTER RHB Uncapped 30 Choudhary",
  "196 27 UBA4 Rohan Kunnummal India KCA 10/05/1998 28 BATTER RHB RIGHT ARM Leg Spin Uncapped 30 Kunnummal",
  "197 27 UBA4 Sachin Yadav India RCA 14/10/2004 22 BATTER LHB RIGHT ARM Off Spin Uncapped 30 Yadav",
  "198 27 UBA4 Salman Nizar India KCA 30/06/1997 29 BATTER LHB Uncapped 30 Nizar",
  "199 27 UBA4 Yajas Sharma India DDCA 21/08/2005 21 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Sharma",
  "200 28 UAL4 Aman Bhadoriya India MPCA 15/10/2001 25 ALL-ROUNDER RHB LEFT ARM Slow Orthodox Uncapped 30 Bhadoriya",
  "201 28 UAL4 Arjun Azad India UTCA 08/08/2001 25 ALL-ROUNDER RHB RIGHT ARM Leg Spin Uncapped 30 Azad",
  "202 28 UAL4 Aryaman Singh India HPCA 30/04/2002 24 ALL-ROUNDER RHB LEFT ARM Slow Orthodox Uncapped 30 Singh",
  "203 28 UAL4 Maxwell Swaminathan India MCA 18/01/1999 28 ALL-ROUNDER RHB RIGHT ARM Off Spin Uncapped 30 Swaminathan",
  "204 28 UAL4 Pugazhendi Akash India CAP 28/11/2003 23 ALL-ROUNDER LHB RIGHT ARM Off Spin Uncapped 30 Akash",
  "205 28 UAL4 Ritik Tada India MPCA 10/10/2002 24 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Tada",
  "206 28 UAL4 Sunny Sandhu India TNCA 15/10/2003 23 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Sandhu",
  "207 28 UAL4 Yash Kadam India VCA 29/12/1999 27 ALL-ROUNDER LHB RIGHT ARM Off Spin Uncapped 30 Kadam",
  "208 29 UFA4 Anshuman Hooda India DDCA 04/01/2001 26 BOWLER RHB RIGHT ARM Fast Uncapped 30 Hooda",

  // PAGE 5 (209 - 260)
  "209 29 UFA4 Arbind Rai India KSCA 26/10/2001 25 BOWLER RHB RIGHT ARM Medium Fast Uncapped 30 Rai",
  "210 29 UFA4 Atif Mushtaq India JKCA 20/03/2003 24 BOWLER LHB RIGHT ARM Fast Uncapped 30 Mushtaq",
  "211 29 UFA4 Ishant Bhardwaj India HCA 13/10/2003 23 BOWLER RHB LEFT ARM Fast Uncapped 30 Bhardwaj",
  "212 29 UFA4 JJ Basson South Africa 07/04/2008 18 BOWLER LHB LEFT ARM Fast Uncapped 30 Basson",
  "213 29 UFA4 Rakshan Readdi India HYCA 29/09/2000 26 BOWLER RHB RIGHT ARM Fast Uncapped 30 Readdi",
  "214 29 UFA4 Vidwath Kaverappa India KSCA 25/02/1999 28 BOWLER RHB RIGHT ARM Fast Medium 1 Uncapped 30 Kaverappa",
  "215 29 UFA4 Vijay Kumar India UPCA 24/12/2005 21 BOWLER RHB RIGHT ARM Fast Uncapped 30 Kumar",
  "216 30 FA5 Blair Tickner New Zealand 13/10/1993 33 BOWLER RHB RIGHT ARM Fast Medium 6 21 19 Capped 100 Tickner",
  "217 30 FA5 Jayden Seales West Indies 10/09/2001 25 BOWLER LHB RIGHT ARM Fast Medium 32 36 9 Capped 150 Seales",
  "218 30 FA5 Matthew Potts England 29/10/1998 28 BOWLER RHB RIGHT ARM Fast Medium 11 11 1 Capped 75 Potts",
  "219 30 FA5 Reece Topley England 21/02/1994 33 BOWLER RHB LEFT ARM Fast 30 35 6 Capped 75 Topley",
  "220 30 FA5 Richard Gleeson England 02/12/1987 39 BOWLER RHB RIGHT ARM Fast 6 3 RCB 0 Capped 150 Gleeson",
  "221 31 UBA5 Anirudh Singh India RCA 15/10/2002 24 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Singh",
  "222 31 UBA5 Anmol Sharma India DDCA 10/12/2000 26 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Sharma",
  "223 31 UBA5 Matthew de Villiers South Africa 21/11/2000 26 BATTER RHB Uncapped 30 de Villiers",
  "224 31 UBA5 Musaif Ajaz India JKCA 03/08/2002 24 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Ajaz",
  "225 31 UBA5 Rahul Raj Namala India CAU 10/05/2000 26 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Namala",
  "226 32 UAL5 Atharva Ankolekar India MCA 26/09/2000 26 ALL-ROUNDER LHB LEFT ARM Slow Orthodox 0 MI 0 Uncapped 30 Ankolekar",
  "227 32 UAL5 Daksh Kamra India HCA 09/01/2003 24 ALL-ROUNDER RHB RIGHT ARM Leg Spin 0 KKR 0 Uncapped 30 Kamra",
  "228 32 UAL5 Dev Lakra India DDCA 27/01/2003 24 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Lakra",
  "229 32 UAL5 Eden Apple Tom India KCA 02/07/2005 21 ALL-ROUNDER RHB RIGHT ARM Fast Uncapped 30 Tom",
  "230 32 UAL5 Jordan Thompson England 09/10/1996 30 ALL-ROUNDER LHB RIGHT ARM Fast Medium Uncapped 50 Thompson",
  "231 32 UAL5 Madhav Singh Pathania India PCA 02/10/2000 26 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Pathania",
  "232 32 UAL5 Sairaj Patil India MCA 31/10/1996 30 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Patil",
  "233 32 UAL5 Swapnil Singh India TNCA 22/01/1991 36 ALL-ROUNDER RHB LEFT ARM Slow Orthodox 14 RCB 0 Uncapped 30 Singh",
  "234 33 UFA5 Divansh Rawat India DDCA 18/09/2005 21 BOWLER RHB RIGHT ARM Fast Uncapped 50 Rawat",
  "235 33 UFA5 Ganesh Suthar India HCA 24/10/2003 23 BOWLER RHB RIGHT ARM Fast Medium Uncapped 30 Suthar",
  "236 33 UFA5 Jitender Rana India HPCA 29/05/1998 28 BOWLER RHB RIGHT ARM Fast Uncapped 30 Rana",
  "237 33 UFA5 Lalit Yadav India OCA 17/12/1995 31 BOWLER RHB RIGHT ARM Fast Uncapped 30 Yadav",
  "238 33 UFA5 Manit Jasrotia India JKCA 19/11/2003 23 BOWLER RHB RIGHT ARM Fast Medium Uncapped 30 Jasrotia",
  "239 33 UFA5 Parush Mandal India MPCA 24/08/2003 23 BOWLER RHB RIGHT ARM Fast Uncapped 30 Mandal",
  "240 34 UBA6 Dheeraj Kumar India ACA 04/09/1999 27 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Kumar",
  "241 34 UBA6 S Sooraj Varma India ACA 24/11/2002 24 BATTER RHB Uncapped 30 Varma",
  "242 34 UBA6 Shubham Khajuria India JKCA 13/09/1995 31 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Khajuria",
  "243 34 UBA6 Sumeir Zaveri India MCA 09/11/2002 24 BATTER RHB RIGHT ARM Medium Fast Uncapped 30 Zaveri",
  "244 34 UBA6 Yash Bhatia India DDCA 09/01/2005 22 BATTER RHB RIGHT ARM Off Spin Uncapped 30 Bhatia",
  "245 35 UAL6 Aman Khan India CAP 23/11/1996 30 ALL-ROUNDER RHB RIGHT ARM Medium Fast 12 CSK 0 Uncapped 30 Khan",
  "246 35 UAL6 Atit Sheth India BCA 03/02/1996 31 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Sheth",
  "247 35 UAL6 Chiragvir Dhindsa India UTCA 30/01/2001 26 ALL-ROUNDER RHB RIGHT ARM Off Spin Uncapped 30 Dhindsa",
  "248 35 UAL6 Hrithik Shokeen India DDCA 14/08/2000 26 ALL-ROUNDER RHB RIGHT ARM Off Spin 13 Uncapped 30 Shokeen",
  "249 35 UAL6 Mayank Rawat India DDCA 04/12/1999 27 ALL-ROUNDER RHB RIGHT ARM Off Spin 1 MI 1 Uncapped 30 Rawat",
  "250 35 UAL6 Praveen Dubey India KSCA 01/07/1993 33 ALL-ROUNDER RHB RIGHT ARM Leg Spin 5 PBKS 0 Uncapped 30 Dubey",
  "251 35 UAL6 Tanush Kotian India MCA 16/10/1998 28 ALL-ROUNDER RHB RIGHT ARM Off Spin 1 Uncapped 30 Kotian",
  "252 35 UAL6 Yuvraj Chaudhary India CAU 06/10/2001 25 ALL-ROUNDER LHB LEFT ARM Slow Orthodox 0 Uncapped 30 Chaudhary",
  "253 36 UFA6 Ajay Yadav India DDCA 09/09/2000 26 BOWLER LHB RIGHT ARM Fast Uncapped 30 Yadav",
  "254 36 UFA6 Gideon Peters South Africa 06/08/1999 27 BOWLER RHB RIGHT ARM Fast Uncapped 30 Peters",
  "255 36 UFA6 Harsh Tanna India MCA 09/11/1998 28 BOWLER LHB LEFT ARM Fast Uncapped 30 Tanna",
  "256 36 UFA6 Irfan Umair India MCA 27/07/1996 30 BOWLER LHB LEFT ARM Medium Fast Uncapped 30 Umair",
  "257 36 UFA6 Sayed Irfan Aftab India CAB 20/11/2003 23 BOWLER RHB RIGHT ARM Fast Uncapped 30 Aftab",
  "258 36 UFA6 Sunil Kumar India JKCA 11/03/1997 30 BOWLER RHB LEFT ARM Medium Fast Uncapped 30 Kumar",
  "259 37 UAL7 Divyansh Joshi India UPCA 24/09/2001 25 ALL-ROUNDER RHB RIGHT ARM Fast Medium Uncapped 30 Joshi",
  "260 37 UAL7 Kartik Siddhu India UPCA 24/09/2005 21 ALL-ROUNDER RHB RIGHT ARM Leg Spin Uncapped 30 Siddhu",

  // PAGE 6 (261 - 282)
  "261 37 UAL7 R Rajkumar India TNCA 21/09/1993 33 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Rajkumar",
  "262 37 UAL7 Rajandeep Singh India JSCA 05/09/2002 24 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Singh",
  "263 37 UAL7 Sammar Gajjar India SCA 14/08/2003 23 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Gajjar",
  "264 37 UAL7 Shubhang Hegde India KSCA 30/03/2001 26 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Hegde",
  "265 37 UAL7 Vanshaj Sharma India JKCA 11/08/2003 23 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Sharma",
  "266 37 UAL7 Yash Dabas India DDCA 08/12/2004 22 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Dabas",
  "267 38 UAL8 Amshi de Silva USA 11/11/2001 25 ALL-ROUNDER RHB RIGHT ARM Fast Associate 40 de Silva",
  "268 38 UAL8 Aryan Pandey India MPCA 23/01/2004 23 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Pandey",
  "269 38 UAL8 Ashwanth Valthapa India TNCA 16/06/2001 25 ALL-ROUNDER LHB RIGHT ARM Off Spin Uncapped 30 Valthapa",
  "270 38 UAL8 Harsh Tyagi India DDCA 23/12/1999 27 ALL-ROUNDER LHB LEFT ARM Slow Orthodox Uncapped 30 Tyagi",
  "271 38 UAL8 Luckyraj Vaghela India SCA 14/04/2002 24 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Vaghela",
  "272 38 UAL8 Mopada Ravikiran India ACA 20/07/2002 24 ALL-ROUNDER RHB RIGHT ARM Leg Spin Uncapped 30 Ravikiran",
  "273 38 UAL8 Rohit Kumar India CAB 19/11/2001 25 ALL-ROUNDER RHB RIGHT ARM Fast Uncapped 30 Kumar",
  "274 38 UAL8 Yash Rathod India VCA 16/05/2000 26 ALL-ROUNDER LHB RIGHT ARM Leg Spin Uncapped 30 Rathod",
  "275 39 UAL9 Ankit Dabas India DDCA 14/11/1992 34 ALL-ROUNDER RHB RIGHT ARM Off Spin Uncapped 30 Dabas",
  "276 39 UAL9 Irfan ul-Haq India CAP 08/04/1996 30 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 ul-Haq",
  "277 39 UAL9 Jitender Pal India CAU 20/12/1999 27 ALL-ROUNDER RHB RIGHT ARM Off Spin Uncapped 30 Pal",
  "278 39 UAL9 Jonty Sidhu India DDCA 09/12/1997 29 ALL-ROUNDER LHB RIGHT ARM Off Spin Uncapped 30 Sidhu",
  "279 39 UAL9 Pavan Shankar India CAP 27/12/1998 28 ALL-ROUNDER RHB RIGHT ARM Leg Spin Uncapped 30 Shankar",
  "280 39 UAL9 Rohan Rana India DDCA 12/01/2002 25 ALL-ROUNDER RHB RIGHT ARM Medium Fast Uncapped 30 Rana",
  "281 39 UAL9 Siddhant Bansal India DDCA 15/03/1999 28 ALL-ROUNDER RHB LEFT ARM Unorthodox Uncapped 30 Bansal",
  "282 39 UAL9 Sumit Sharma India PCA 09/07/2000 26 ALL-ROUNDER RHB RIGHT ARM Fast Uncapped 30 Sharma",
];

const COUNTRIES = [
  'New Zealand',
  'South Africa',
  'West Indies',
  'Sri Lanka',
  'Afghanistan',
  'Australia',
  'Zimbabwe',
  'England',
  'India',
  'USA',
];

const BOWLING_STYLES = [
  'RIGHT ARM Medium Fast',
  'RIGHT ARM Fast Medium',
  'RIGHT ARM Off Spin',
  'RIGHT ARM Leg Spin',
  'RIGHT ARM Fast',
  'LEFT ARM Medium Fast',
  'LEFT ARM Fast Medium',
  'LEFT ARM Slow Orthodox',
  'LEFT ARM Unorthodox',
  'LEFT ARM Fast',
];

const FRANCHISE_SET = new Set<FranchiseCode>([
  'CSK',
  'DC',
  'GT',
  'KKR',
  'LSG',
  'MI',
  'PBKS',
  'RCB',
  'RR',
  'SRH',
]);

export function getSetCategoryName(setCode: string): string {
  const prefix = setCode.replace(/\d+$/, '');
  switch (prefix) {
    case 'BA':
      return 'Capped Batters';
    case 'AL':
      return 'Capped All-Rounders';
    case 'WK':
      return 'Capped Wicketkeepers';
    case 'FA':
      return 'Capped Fast Bowlers';
    case 'SP':
      return 'Capped Spin Bowlers';
    case 'UBA':
      return 'Uncapped Batters';
    case 'UAL':
      return 'Uncapped All-Rounders';
    case 'UWK':
      return 'Uncapped Wicketkeepers';
    case 'UFA':
      return 'Uncapped Fast Bowlers';
    case 'USP':
      return 'Uncapped Spin Bowlers';
    default:
      return setCode;
  }
}

function mapSpecialismToRole(specialism: string): PlayerRole {
  switch (specialism.toUpperCase()) {
    case 'BATTER':
      return 'Batter';
    case 'ALL-ROUNDER':
      return 'All-rounder';
    case 'WICKETKEEPER':
      return 'Wicketkeeper-batter';
    case 'BOWLER':
      return 'Bowler';
    default:
      return 'Batter';
  }
}

function estimateRatingsFromPrice(role: PlayerRole, basePriceLakhs: number, capped: CappedStatus) {
  const tier =
    basePriceLakhs >= 200
      ? 89
      : basePriceLakhs >= 150
        ? 85
        : basePriceLakhs >= 100
          ? 82
          : basePriceLakhs >= 75
            ? 79
            : capped === 'Capped'
              ? 77
              : 74;

  if (role === 'Batter' || role === 'Wicketkeeper-batter') {
    return { battingRating: tier, bowlingRating: 25, fieldingRating: 80, overallRating: tier };
  }
  if (role === 'Bowler') {
    return { battingRating: 30, bowlingRating: tier, fieldingRating: 78, overallRating: tier };
  }
  return {
    battingRating: Math.max(60, tier - 3),
    bowlingRating: Math.max(60, tier - 4),
    fieldingRating: 82,
    overallRating: tier,
  };
}

function normalizePdfBattingStyle(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper === 'RHB') return 'Right-hand bat';
  if (upper === 'LHB') return 'Left-hand bat';
  return raw.trim() || 'Not Available in Source';
}

function normalizePdfBowlingStyle(raw: string): string {
  const clean = raw.trim();
  if (!clean) return 'Not Available in Source';
  const map: Record<string, string> = {
    'RIGHT ARM Medium Fast': 'Right-arm medium-fast',
    'RIGHT ARM Fast Medium': 'Right-arm fast-medium',
    'RIGHT ARM Off Spin': 'Right-arm off-break',
    'RIGHT ARM Leg Spin': 'Right-arm leg-break',
    'RIGHT ARM Fast': 'Right-arm fast',
    'LEFT ARM Medium Fast': 'Left-arm medium-fast',
    'LEFT ARM Fast Medium': 'Left-arm fast-medium',
    'LEFT ARM Slow Orthodox': 'Left-arm orthodox',
    'LEFT ARM Unorthodox': 'Left-arm wrist-spin',
    'LEFT ARM Fast': 'Left-arm fast',
  };
  return map[clean] || clean;
}

export function parseOfficialAuctionPdfPlayers(): Player[] {
  const players: Player[] = [];

  for (const raw of OFFICIAL_PDF_RAW_LINES) {
    // 1. Parse prefix: "<srNo> <setNo> <setCode> <rest>"
    const headMatch = raw.match(/^(\d+)\s+(\d+)\s+([A-Z]+\d+)\s+(.+)$/);
    if (!headMatch) {
      throw new Error(`Failed to parse header of PDF line: ${raw}`);
    }
    const serialNumber = Number(headMatch[1]);
    const setNumber = Number(headMatch[2]);
    const setCode = headMatch[3];
    let rest = headMatch[4];

    // 2. Parse DOB + Age + Specialism + Batting Hand anchor
    const anchorMatch = rest.match(
      /^(.+?)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2})\s+(BATTER|ALL-ROUNDER|WICKETKEEPER|BOWLER)\s+(RHB|LHB)(?:\s+(.*))?$/
    );
    if (!anchorMatch) {
      throw new Error(`Failed to parse DOB/Specialism anchor on Sr ${serialNumber}: ${raw}`);
    }

    const beforeDob = anchorMatch[1].trim();
    const dob = anchorMatch[2];
    const age = Number(anchorMatch[3]);
    const officialSpecialism = anchorMatch[4];
    const battingStyle = normalizePdfBattingStyle(anchorMatch[5]);
    let afterHand = (anchorMatch[6] || '').trim();

    // 3. Extract Country + optional State Association from beforeDob
    let country = '';
    let stateAssociation: string | null = null;
    let fullName = '';

    for (const c of COUNTRIES) {
      const idx = beforeDob.lastIndexOf(` ${c}`);
      if (idx !== -1) {
        const trailing = beforeDob.slice(idx + 1 + c.length).trim();
        // Either trailing is empty (overseas) or an uppercase state association code (India)
        if (trailing === '' || /^[A-Z]+$/.test(trailing)) {
          country = c;
          stateAssociation = trailing || null;
          fullName = beforeDob.slice(0, idx).trim();
          break;
        }
      }
    }

    if (!country || !fullName) {
      throw new Error(`Failed to parse country/name on Sr ${serialNumber}: ${beforeDob}`);
    }

    // 4. Extract optional Bowling Style from start of afterHand
    let rawBowlingStyle = '';
    for (const bs of BOWLING_STYLES) {
      if (afterHand === bs || afterHand.startsWith(`${bs} `)) {
        rawBowlingStyle = bs;
        afterHand = afterHand.slice(bs.length).trim();
        break;
      }
    }
    const bowlingStyle = normalizePdfBowlingStyle(rawBowlingStyle);

    // 5. Extract C/U/A + Reserve Price Rs Lakh + repeated Surname at end
    const tailMatch = afterHand.match(/^(.*?)\b(Capped|Uncapped|Associate)\s+(\d+)\s+(.+)$/);
    if (!tailMatch) {
      throw new Error(`Failed to parse C/U/A & Reserve Price on Sr ${serialNumber}: ${afterHand}`);
    }

    const statsAndTeam = tailMatch[1].trim();
    const cappedStatus = tailMatch[2] as CappedStatus;
    const basePriceLakhs = Number(tailMatch[3]);
    const repeatedSurname = tailMatch[4].trim();

    // Verify surname matches end of fullName
    if (!fullName.endsWith(repeatedSurname)) {
      throw new Error(
        `Surname mismatch on Sr ${serialNumber}: fullName="${fullName}" vs tail="${repeatedSurname}"`
      );
    }

    // 6. Extract 2026 IPL Team (previousFranchise) if present in statsAndTeam
    let previousFranchise: FranchiseCode | null = null;
    for (const tok of statsAndTeam.split(/\s+/)) {
      if (FRANCHISE_SET.has(tok as FranchiseCode)) {
        previousFranchise = tok as FranchiseCode;
        break;
      }
    }

    const role = mapSpecialismToRole(officialSpecialism);
    const ratings = estimateRatingsFromPrice(role, basePriceLakhs, cappedStatus);

    players.push({
      id: `ipl27-auc-${String(serialNumber).padStart(3, '0')}`,
      name: fullName,
      imageUrl: ROLE_DEFAULT_IMAGES[role],
      country,
      isOverseas: country !== 'India',
      role,
      officialSpecialism,
      battingStyle,
      bowlingStyle,
      cappedStatus,
      basePriceLakhs,
      status: 'AVAILABLE',
      previousFranchise,
      retainedFranchise: null,
      retainedPriceLakhs: null,
      auctionSet: setCode,
      serialNumber,
      setNumber,
      setCode,
      categoryName: getSetCategoryName(setCode),
      stateAssociation,
      dob,
      age,
      tradedPlayer: false,
      battingRating: ratings.battingRating,
      bowlingRating: ratings.bowlingRating,
      fieldingRating: ratings.fieldingRating,
      overallRating: ratings.overallRating,
      notes: 'Official TATA IPL 2027 Auction List (3 Dec 2026)',
      dataSource: 'OFFICIAL_PDF',
    });
  }

  return players;
}

export function loadOfficialRetainedPlayersFromCsv(): {
  retainedPlayers: Player[];
  marcoJansenWithdrawn: Player;
  originalCsvCount: number;
} {
  const csvPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/ipl_2027_retained_players_c0f2e621.csv'
  );
  const raw = fs.readFileSync(csvPath, 'utf8');
  const lines = parseCsvLines(raw);
  const headers = lines[0].map((h) => h.trim().toLowerCase());

  const idxOf = (col: string) => headers.indexOf(col);
  const iName = idxOf('player_name');
  const iFranchise = idxOf('franchise');
  const iType = idxOf('player_type');
  const iTraded = idxOf('traded_player');
  const iBasePrice = idxOf('base_price_lakhs');
  const iRole = idxOf('role');
  const iCountry = idxOf('country');
  const iSourceNote = idxOf('source_note');

  const retainedPlayers: Player[] = [];
  let marcoFound = false;
  let originalCsvCount = 0;

  for (let r = 1; r < lines.length; r++) {
    const row = lines[r];
    const name = (row[iName] || '').trim();
    if (!name) continue;
    originalCsvCount += 1;

    const franchise = (row[iFranchise] || '').trim().toUpperCase() as FranchiseCode;
    const playerType = (row[iType] || '').trim().toUpperCase();
    const isOverseas = playerType === 'OVERSEAS';
    const tradedPlayer = (row[iTraded] || '').trim().toUpperCase() === 'TRUE';
    const rawPrice = (row[iBasePrice] || '').trim();
    const rawRole = (row[iRole] || '').trim();
    const rawCountry = (row[iCountry] || '').trim();
    const sourceNote = (row[iSourceNote] || '').trim();

    // Remove ONLY Marco Jansen from retained players & PBKS retained squad
    if (name.toLowerCase() === 'marco jansen' && franchise === 'PBKS') {
      marcoFound = true;
      continue;
    }

    const verified = lookupRetainedProfile(name);

    const country =
      rawCountry || verified?.country || (isOverseas ? 'Overseas (Not Available in Source)' : 'India');
    const role: PlayerRole =
      rawRole === 'Batter' ||
      rawRole === 'Bowler' ||
      rawRole === 'All-rounder' ||
      rawRole === 'Wicketkeeper-batter'
        ? rawRole
        : verified?.role || 'Not Specified';

    const officialSpecialism =
      verified?.category ||
      (role === 'Batter'
        ? 'BATTER'
        : role === 'Bowler'
          ? 'BOWLER'
          : role === 'All-rounder'
            ? 'ALL-ROUNDER'
            : role === 'Wicketkeeper-batter'
              ? 'WICKETKEEPER'
              : 'Not Available in Source');

    const battingStyle = verified?.battingStyle || 'Not Available in Source';
    const bowlingStyle = verified?.bowlingStyle || 'Not Available in Source';
    const cappedStatus: CappedStatus = verified?.cappedStatus || 'Not Specified';

    const slug = `${franchise.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    // NEVER guess or invent retention prices — preserve null when not officially supplied
    const parsedPrice = rawPrice && Number.isFinite(Number(rawPrice)) ? Number(rawPrice) : 0;
    const ratings = estimateRatingsFromPrice(
      role,
      cappedStatus === 'Capped' ? 150 : 50,
      cappedStatus
    );

    retainedPlayers.push({
      id: `ipl27-ret-${slug}`,
      name,
      imageUrl: ROLE_DEFAULT_IMAGES[role],
      country,
      isOverseas,
      role,
      officialSpecialism,
      battingStyle,
      bowlingStyle,
      cappedStatus,
      basePriceLakhs: parsedPrice,
      status: 'RETAINED',
      previousFranchise: franchise,
      retainedFranchise: franchise,
      retainedPriceLakhs: parsedPrice > 0 ? parsedPrice : null,
      auctionSet: 'Retained',
      serialNumber: null,
      setNumber: null,
      setCode: null,
      categoryName: 'Retained Players',
      stateAssociation: null,
      dob: null,
      age: null,
      tradedPlayer,
      battingRating: ratings.battingRating,
      bowlingRating: ratings.bowlingRating,
      fieldingRating: ratings.fieldingRating,
      overallRating: ratings.overallRating,
      notes: sourceNote || 'Official IPL 2027 retention announcement',
      dataSource: 'OFFICIAL_RETENTION_CSV',
    });
  }

  if (!marcoFound) {
    throw new Error('Expected Marco Jansen PBKS record not found in retained CSV!');
  }

  // Marco Jansen preserved strictly as WITHDRAWN (excluded from PBKS retained squad and active auction pool)
  const marcoJansenWithdrawn: Player = {
    id: 'pl-marco-jansen',
    name: 'Marco Jansen',
    imageUrl: ROLE_DEFAULT_IMAGES['All-rounder'],
    country: 'South Africa',
    isOverseas: true,
    role: 'All-rounder',
    officialSpecialism: 'ALL-ROUNDER',
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'Left-arm fast',
    cappedStatus: 'Capped',
    basePriceLakhs: 700,
    status: 'WITHDRAWN',
    previousFranchise: 'PBKS',
    retainedFranchise: null,
    retainedPriceLakhs: null,
    auctionSet: 'Withdrawn',
    serialNumber: null,
    setNumber: null,
    setCode: null,
    categoryName: 'Withdrawn',
    stateAssociation: null,
    dob: null,
    age: null,
    tradedPlayer: false,
    battingRating: 72,
    bowlingRating: 86,
    fieldingRating: 82,
    overallRating: 80,
    notes:
      'Removed from PBKS retained squad and marked WITHDRAWN. Excluded from active PBKS squad and active auction pool. Previous ₹7.00 Cr salary already reflected in PBKS ₹25.60 Cr purse.',
    dataSource: 'CUSTOM_WITHDRAWN',
  };

  return {
    retainedPlayers,
    marcoJansenWithdrawn,
    originalCsvCount,
  };
}
