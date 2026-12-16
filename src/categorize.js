// Categories, merchant rules, transaction types and the earn keys card issuers use.
import { cleanMerchant } from './util.js';

// cpi: Statistics Canada CPI major component the category rolls up to (for the personal-cpi export).
export const CATEGORIES = [
  { id: 'groceries', label: 'Groceries', cpi: 'food-stores' },
  { id: 'dining', label: 'Restaurants & coffee', cpi: 'food-restaurants' },
  { id: 'delivery', label: 'Food delivery', cpi: 'food-restaurants' },
  { id: 'gas', label: 'Gas & EV charging', cpi: 'transportation' },
  { id: 'transit', label: 'Transit & parking', cpi: 'transportation' },
  { id: 'rideshare', label: 'Rideshare & taxi', cpi: 'transportation' },
  { id: 'streaming', label: 'Streaming & gaming', cpi: 'recreation' },
  { id: 'subscriptions', label: 'Apps & software', cpi: 'recreation' },
  { id: 'bills', label: 'Phone, internet & bills', cpi: 'household' },
  { id: 'shopping', label: 'Shopping', cpi: 'other' },
  { id: 'clothing', label: 'Clothing', cpi: 'clothing' },
  { id: 'drugstore', label: 'Drugstore & personal care', cpi: 'health' },
  { id: 'alcohol', label: 'Alcohol & cannabis', cpi: 'alcohol' },
  { id: 'entertainment', label: 'Entertainment & events', cpi: 'recreation' },
  { id: 'travel', label: 'Travel', cpi: 'transportation' },
  { id: 'fitness', label: 'Fitness', cpi: 'recreation' },
  { id: 'education', label: 'School & books', cpi: 'recreation' },
  { id: 'home', label: 'Home & furniture', cpi: 'household' },
  { id: 'other', label: 'Everything else', cpi: 'other' },
];
export const CAT = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

export const CPI_COMPONENTS = [
  { id: 'food-stores', name: 'Food purchased from stores', major: 'Food' },
  { id: 'food-restaurants', name: 'Food purchased from restaurants', major: 'Food' },
  { id: 'household', name: 'Household operations, furnishings and equipment', major: 'Household operations, furnishings and equipment' },
  { id: 'clothing', name: 'Clothing and footwear', major: 'Clothing and footwear' },
  { id: 'transportation', name: 'Transportation', major: 'Transportation' },
  { id: 'health', name: 'Health and personal care', major: 'Health and personal care' },
  { id: 'recreation', name: 'Recreation, education and reading', major: 'Recreation, education and reading' },
  { id: 'alcohol', name: 'Alcoholic beverages, tobacco products and recreational cannabis', major: 'Alcoholic beverages, tobacco products and recreational cannabis' },
];

// [pattern, category, flags]. First match wins. Patterns run on the upper-cased raw description.
// Flags: sobeys / loblaw / shoppers / esso (merchant-specific card bonuses), bigbox (no grocery bonus:
// Walmart & Costco code as discount/warehouse stores), egames, hotel, recurring (usually billed monthly).
const R = (re, cat, flags = {}) => ({ re, cat, flags });
export const RULES = [
  // Food delivery before restaurants (Uber Eats vs Uber trips)
  R(/UBER\s*\*?\s*EATS|UBEREATS|UBER\s+\*?EATS/, 'delivery'),
  R(/DOORDASH|DD \*DOORDASH|SKIP ?THE ?DISHES|SKIPTHEDISHES|FANTUAN|INSTACART|GRUBHUB|FOODORA|RITUAL\.CO/, 'delivery'),
  R(/\bUBER\b|\bLYFT\b|TAXI|BECK TAXI|RED TOP|\bCAB\b|KABU|CO-OP CABS/, 'rideshare'),
  // Groceries
  R(/SOBEYS|SAFEWAY|FRESHCO|FOODLAND|LONGO'?S|THRIFTY FOODS|IGA\b|FARM BOY|LAWTONS/, 'groceries', { sobeys: true }),
  R(/LOBLAW|ZEHRS|NO ?FRILLS|SUPERSTORE|FORTINOS|VALU-?MART|YOUR INDEPENDENT|INDEPENDENT CITY|PROVIGO|MAXI\b|T&T|T & T|WHOLESALE CLUB/, 'groceries', { loblaw: true }),
  R(/FOOD BASICS|METRO\b|ADONIS|WALMART SUPERCENTER GROCERY|WHOLE FOODS|SUPERMARKET|GROCERY|GROCER|NATIONS FRESH|FIESTA FARMS|BULK BARN|FRESH ST|GIANT TIGER|M&M FOOD|SUMMERHILL|DE LUCA|STONE STORE|ANGELINE'?S|BYTOWN|QUALITY FOODS/, 'groceries'),
  R(/COSTCO(?! GAS)|WAL-?MART|WALMART/, 'groceries', { bigbox: true }),
  // Gas
  R(/ESSO|MOBIL\b/, 'gas', { esso: true }),
  R(/PETRO-?CANADA|PETRO CAN|SHELL\b|PIONEER|ULTRAMAR|HUSKY|CHEVRON|CO-OP GAS|COSTCO GAS|CIRCLE K|MACEWEN|FAS GAS|IRVING|SUNOCO|CANADIAN TIRE GAS|GAS BAR|TESLA SUPERCHARG|\bFLO\b|CHARGEPOINT|ELECTRIFY|PETROCAN/, 'gas'),
  // Transit & parking
  R(/PRESTO|METROLINX|GO TRANSIT|\bTTC\b|GUELPH TRANSIT|GRAND RIVER TRANSIT|\bGRT\b|OC TRANSPO|MIWAY|BRAMPTON TRANSIT|VIA RAIL|UP EXPRESS|COMPASS|IMPARK|INDIGO PARK|GREEN P|PRECISE PARKLINK|HONK|PAYBYPHONE|PARKING|EASYPARK|SP PLUS|TRANSIT/, 'transit'),
  // Streaming & gaming
  R(/NETFLIX|SPOTIFY|DISNEY ?PLUS|DISNEYPLUS|CRAVE|PRIME VIDEO|AMAZON PRIME VID|APPLE ?TV|YOUTUBE ?PREMIUM|YOUTUBEPREMIUM|GOOGLE \*?YOUTUBE|PARAMOUNT|HBO|TIDAL|DEEZER|AUDIBLE|SIRIUS|TWITCH|CRUNCHYROLL|DAZN|FUBO|APPLE MUSIC|PATREON/, 'streaming', { recurring: true }),
  R(/STEAM ?GAMES|STEAMPOWERED|VALVE|PLAYSTATION|SONY INTERACTIVE|\bPSN\b|XBOX|MICROSOFT\*XBOX|NINTENDO|EPIC GAMES|RIOT GAMES|BLIZZARD|BATTLE\.?NET|EA \*|ELECTRONIC ARTS|ROBLOX|UBISOFT/, 'streaming', { egames: true }),
  // Apps & software
  R(/OPENAI|CHATGPT|ANTHROPIC|CLAUDE\.AI|GITHUB|JETBRAINS|NOTION|FIGMA|ADOBE|CANVA|DROPBOX|ICLOUD|APPLE\.COM\/BILL|APPLE\.COM|GOOGLE ?\*?(STORAGE|ONE|CLOUD|WORKSPACE|PLAY)|GOOGLE \*|MICROSOFT|MSFT|OFFICE 365|GRAMMARLY|DUOLINGO|LINKEDIN|1PASSWORD|NORDVPN|EXPRESSVPN|PROTON|NAMECHEAP|GODADDY|VERCEL|NETLIFY|DIGITALOCEAN|\bAWS\b|AMAZON WEB SERVICES|HEROKU|CLOUDFLARE|SQUARESPACE|WIX|MEDIUM|SUBSTACK|CURSOR|REPLIT|LEETCODE|COURSERA|UDEMY|DATACAMP|BRILLIANT|CHEGG|QUIZLET|STUDOCU|SNAPCHAT|DISCORD|TINDER|BUMBLE|\bHINGE\b/, 'subscriptions', { recurring: true }),
  // Phone, internet, bills
  R(/ROGERS|BELL CANADA|BELL MOBILITY|\bBELL\b|TELUS|FIDO|KOODO|VIRGIN PLUS|VIRGIN MOBILE|FREEDOM MOBILE|PUBLIC MOBILE|CHATR|LUCKY MOBILE|FIZZ|COGECO|SHAW|VIDEOTRON|EASTLINK|START\.CA|TEKSAVVY|ALECTRA|HYDRO|ENBRIDGE|UTILITIES|GUELPH HYDRO|INSURANCE|SQUARE ONE INS|BELAIR|INTACT|DESJARDINS INS|SONNET|STATE FARM|CO-OPERATORS|\bRENT\b|LANDLORD|CONDO/, 'bills', { recurring: true }),
  // Drugstore & personal care
  R(/SHOPPERS|PHARMAPRIX/, 'drugstore', { shoppers: true }),
  R(/REXALL|LONDON DRUGS|JEAN COUTU|GUARDIAN|IDA PHARM|PHARMASAVE|PHARMACY|PHARMA|DRUG MART|SEPHORA|BARBER|SALON|\bHAIR|CUTS|\bULTA\b|\bLUSH\b|BATH & BODY|OPTOMETR|DENTAL|DENTIST|CLINIC|PHYSIO|CHIRO|MASSAGE/, 'drugstore'),
  // Alcohol & cannabis
  R(/LCBO|BEER STORE|WINE RACK|WINE SHOP|LIQUOR|SAQ\b|BC LIQUOR|CANNABIS|OCS\b|ONTARIO CANNABIS|TOKYO SMOKE|SPIRITLEAF|FIRE & FLOWER|HIGH TIDE|CANNA CABANA/, 'alcohol'),
  // Restaurants & coffee
  R(/TIM HORTON|\bTIMS?\b|STARBUCKS|SECOND CUP|BALZAC|COFFEE|CAFE|CAFÉ|ESPRESSO|\bTEA\b|CHATIME|\bCOCO\b|GONG CHA|KUNG FU TEA|BUBBLE|BOBA|DAVIDS ?TEA|PEET|BRIDGEHEAD|MCDONALD|MCDONALDS|MC DONALD|BURGER KING|WENDY|A&W|A & W|HARVEY|KFC|POPEYES|SUBWAY|DOMINO|PIZZA|PIZZERIA|LITTLE CAESAR|PANAGO|PAPA JOHN|FRESHII|CHIPOTLE|BARBURRITO|QUESADA|MUCHO BURRITO|TACO|MARY BROWN|DAIRY QUEEN|\bDQ\b|SWISS CHALET|ST-HUBERT|BOSTON PIZZA|MONTANA|EAST SIDE MARIO|KELSEY|JACK ASTOR|MILESTONES|THE KEG|EARLS|CACTUS CLUB|MOXIE|SCORES|DENNY|IHOP|COWS|MENCHIE|BASKIN|COLD STONE|KRISPY|DUNKIN|COBS BREAD|COBS|PANERA|PITA PIT|OSMOW|SHAWARMA|\bPHO\b|SUSHI|RAMEN|THAI|INDIAN|GRILL|BISTRO|BAR & |\bPUB\b|TAVERN|BREWING|BREWERY|DINER|EATERY|KITCHEN|RESTAURANT|RESTO|BAKERY|BAGEL|DONUT|POUTINE|BURGER|WINGS|CHICKEN|NANDO|FIVE GUYS|SMOKE'?S|CHUCK|TACO BELL|PANDA|MANCHU WOK|THAI EXPRESS|SPRING ROLLS|SUSHI SHOP|FAMOUS WOK|BOOSTER JUICE|JUGO JUICE|BUBBLE|CREPE|GELATO|DESSERT|FOOD COURT|UOFG HOSPITALITY|HOSPITALITY SERVICES|CREELMAN|BRASS TAPS|PRINCE GEORGE|MAIN STREET|DINING/, 'dining'),
  // Travel
  R(/MARRIOTT|HILTON|HYATT|HOLIDAY INN|BEST WESTERN|FAIRMONT|SHERATON|WESTIN|DELTA HOTEL|COMFORT INN|RAMADA|TRAVELODGE|AIRBNB|BOOKING\.COM|EXPEDIA HOTEL|HOTELS\.COM|HOSTEL|MOTEL|HOTEL/, 'travel', { hotel: true }),
  R(/AIR CANADA|WESTJET|PORTER|FLAIR|SWOOP|LYNX|SUNWING|AIR TRANSAT|QATAR AIR|EMIRATES|ETIHAD|TURKISH|LUFTHANSA|BRITISH AIR|DELTA AIR|UNITED AIR|AMERICAN AIR|EXPEDIA|KAYAK|SKYSCANNER|FLIGHTHUB|AIRPORT|ENTERPRISE RENT|HERTZ|AVIS|BUDGET RENT|NATIONAL CAR|TURO|GREYHOUND|FLIXBUS|MEGABUS|TRAVEL/, 'travel'),
  // Entertainment & events
  R(/CINEPLEX|LANDMARK CINEMA|IMAX|CINEMA|THEATRE|THEATER|TICKETMASTER|LIVE NATION|STUBHUB|EVENTBRITE|SEATGEEK|TICKETS|BOWLING|ESCAPE ROOM|TOPGOLF|DAVE & BUSTER|PLAYDIUM|MUSEUM|GALLERY|ZOO|CONCERT|SKI |BLUE MOUNTAIN|WONDERLAND|ARCADE/, 'entertainment'),
  // Fitness
  R(/GOODLIFE|FIT4LESS|PLANET FITNESS|ANYTIME FITNESS|LA FITNESS|ORANGETHEORY|F45|CROSSFIT|YMCA|YWCA|CLIMB|BOULDER|YOGA|PILATES|GYM\b|FITNESS|ATHLETIC|ATHLETICS CENTRE|GRYPHON|STRAVA|PELOTON|MYFITNESSPAL/, 'fitness', { recurring: true }),
  // School & books
  R(/UNIVERSITY|UNIV OF|UOFG|U OF G|CO-OP BOOKSTORE|BOOKSTORE|INDIGO|CHAPTERS|\bCOLES\b|PEARSON|MCGRAW|WILEY|CENGAGE|TOPHAT|TOP HAT|IXL|\bPRINT|STAPLES|OFFICE DEPOT|GRAND & TOY|KINDLE|KOBO/, 'education'),
  // Home & furniture
  R(/IKEA|HOME DEPOT|HOMEDEPOT|LOWE'?S|RONA|HOME HARDWARE|CANADIAN TIRE|STRUCTUBE|WAYFAIR|STRUCTUBE|THE BRICK|LEON'?S|BED BATH|HOMESENSE|HOME SENSE|SLEEP COUNTRY|BOUCLAIR|KITCHEN STUFF|LINEN CHEST|PRINCESS AUTO/, 'home'),
  // Clothing
  R(/WINNERS|MARSHALLS|H&M|H & M|UNIQLO|ZARA|\bGAP\b|OLD NAVY|BANANA REPUBLIC|AMERICAN EAGLE|AERIE|ROOTS|LULULEMON|ARITZIA|SPORT CHEK|SPORTCHEK|FOOT LOCKER|SPORTING LIFE|NIKE|ADIDAS|NEW BALANCE|SIMONS|HUDSON'?S BAY|\bHBC\b|THE BAY|\bMARK'?S\b|GARAGE|DYNAMITE|BOOTLEGGER|URBAN OUTFITTERS|FOREVER 21|SHEIN|ZALANDO|SSENSE|ALDO|CALL IT SPRING|SOFTMOC|SKECHERS|LEVI|TOMMY|CALVIN|RALPH LAUREN|PUMA|CONVERSE|\bVANS\b|ARC'?TERYX|PATAGONIA|NORTH FACE|CANADA GOOSE|\bMEC\b|MOUNTAIN EQUIPMENT/, 'clothing'),
  // Shopping
  R(/AMAZON|AMZN|BEST BUY|BESTBUY|APPLE STORE|THE SOURCE|MEMORY EXPRESS|CANADA COMPUTERS|NEWEGG|EBAY|ETSY|TEMU|ALIEXPRESS|WISH\.COM|FACEBK|FACEBOOK MARKET|KIJIJI|SHOPIFY|SHOP\.APP|LONDON DRUG|GIANT TIGER|MICHAELS|DOLLAR|EB GAMES|GAMESTOP|TOYS|MINISO|DOLLARAMA|DOLLAR TREE|DECIEM|CLEARLY|PAYPAL|SQ \*|STORE|SHOP\b|MART\b|OUTLET/, 'shopping'),
];

const RECURRING_HINT = /MONTHLY|MEMBERSHIP|SUBSCRIPTION|SUBSCR|RECURRING|AUTOPAY|PREAUTH|PRE-AUTH|PAD\b/;

export function matchRule(desc, userRules = []) {
  const up = String(desc || '').toUpperCase();
  const merchant = cleanMerchant(desc);
  // user rules are keyed by merchant (exact) or contain-text
  for (const r of userRules) {
    if (r.merchant && r.merchant === merchant) return { cat: r.cat, flags: {}, user: true };
    if (r.text && up.includes(r.text.toUpperCase())) return { cat: r.cat, flags: {}, user: true };
  }
  for (const r of RULES) if (r.re.test(up)) return { cat: r.cat, flags: { ...r.flags, recurring: r.flags.recurring || RECURRING_HINT.test(up) } };
  return { cat: 'other', flags: { recurring: RECURRING_HINT.test(up) }, unknown: true };
}

// ---- Transaction types --------------------------------------------------------
// Card rows: amount > 0 is a charge, amount < 0 a credit.
export function cardType(desc, amount) {
  const up = String(desc || '').toUpperCase();
  if (/PAYMENT\s*-?\s*THANK ?YOU|PAYMENT RECEIVED|PAIEMENT|PREAUTHORIZED PAYMENT|PRE-AUTHORIZED PAYMENT|^PAYMENT\b|TD ATM PAYMENT|ONLINE PAYMENT|BANKING PAYMENT|PYMT|PMT RECEIVED|AUTOPAY PAYMENT/.test(up) && amount < 0) return 'payment';
  if (/CASH ?BACK (DOLLARS )?REDEMPTION|CASHBACK REDEMPTION|REWARDS? REDEMPTION|CASH BACK DOLLARS|STATEMENT CREDIT - REWARD/.test(up) && amount < 0) return 'reward';
  if (/\bINTEREST\b|INT[ÉE]R[ÊE]TS?|FINANCE CHARGE/.test(up)) return amount < 0 ? 'interest-adj' : 'interest';
  if (/CASH ADVANCE(?! INTEREST)|CASH ADV|ATM WITHDRAWAL|CASH WITHDRAWAL|BALANCE TRANSFER|CONVENIENCE CHEQUE/.test(up) && !/FEE/.test(up)) return 'cashadv';
  if (/ANNUAL FEE|OVERLIMIT|OVER-LIMIT|LATE (PAYMENT )?FEE|NSF|RETURNED PAYMENT|FOREIGN (TRANSACTION|CURRENCY) FEE|CASH ADVANCE FEE|SERVICE (FEE|CHARGE)|MONTHLY FEE|CARD FEE|\bFEE\b/.test(up) && !/FEES? REBATE/.test(up)) return amount < 0 ? 'fee-rebate' : 'fee';
  if (amount < 0) return 'refund';
  return 'purchase';
}

// Chequing rows: amount > 0 is money out, amount < 0 money in.
export function chequingType(desc, amount) {
  const up = String(desc || '').toUpperCase();
  const out = amount > 0;
  if (/TD VISA|VISA PREAUTH|TDCT VISA|TD CREDIT CARD|CREDIT CARD|CC PAYMENT|CARD PYMT|MASTERCARD|MASTER CARD|AMEX|AMERICAN EXPRESS|ROGERS BANK|CAPITAL ONE|TANGERINE MC|WEALTHSIMPLE CC/.test(up) && out) return 'card-payment';
  if (/E-?TRANSFER|E-?TFR|ETFR|INTERAC E|SEND E|AUTODEPOSIT|AUTO DEPOSIT/.test(up)) return out ? 'etransfer-out' : 'etransfer-in';
  if (/TFR-TO|TFR-FR|TRANSFER TO|TRANSFER FROM|TFR TO|TFR FROM|\bTFR\b|WEALTHSIMPLE|QUESTRADE|SAVINGS|TFSA|RRSP|INVESTMENT/.test(up)) return 'transfer';
  if (!out && /PAYROLL|PAY\b|PAYRL|SALARY|DIRECT DEP|DIR DEP|GOVT|GOV'T|CANADA RIT|CANADA FED|CANADA PRO|GST|HST|CCB|OSAP|NSLSC|STUDENT LOAN|EI\b|CERB|REFUND|DEPOSIT|INTEREST/.test(up)) return 'income';
  if (/ATM|WITHDRAWAL|ABM/.test(up) && out) return 'cash';
  if (/MONTHLY ACCOUNT FEE|MONTHLY PLAN FEE|SERVICE CHARGE|ACCOUNT FEE|OVERDRAFT|NSF|\bFEE\b/.test(up) && out) return 'fee';
  if (!out) return 'deposit';
  return 'purchase';
}

export const SPEND_TYPES = new Set(['purchase', 'refund']);

// Earn keys: the bonus buckets card issuers define, in priority order (best applicable rate wins).
export function earnKeys(tx) {
  const f = tx.flags || {};
  const keys = [];
  if (tx.foreign) keys.push('foreign');
  switch (tx.category) {
    case 'groceries':
      if (f.bigbox) break;
      keys.push('grocery');
      if (f.sobeys) keys.push('sobeys');
      if (f.loblaw) keys.push('loblaw');
      break;
    case 'dining': keys.push('dining'); break;
    case 'delivery': keys.push('delivery'); break;
    case 'gas': keys.push('gas'); if (f.esso) keys.push('esso'); break;
    case 'transit': keys.push('transit'); break;
    case 'rideshare': keys.push('rideshare'); break;
    case 'streaming': keys.push(f.egames ? 'egames' : 'streaming'); break;
    case 'subscriptions': keys.push('subscriptions'); break;
    case 'drugstore': keys.push('drugstore'); if (f.shoppers) keys.push('shoppers'); break;
    case 'entertainment': keys.push('entertainment'); break;
    case 'travel': keys.push(f.hotel ? 'hotel' : 'travel'); break;
    case 'fitness': keys.push('fitness'); break;
    case 'home': keys.push('home'); break;
    default: break;
  }
  if (tx.recurring || f.recurring) keys.push('recurring');
  return keys;
}
