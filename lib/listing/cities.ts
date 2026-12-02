/**
 * Cities whose names are more than one word, by state, in lower case (2026-12-01, all states). Zillow joins the
 * street and the city of a link with the same hyphen ("1500-S-336th-St-Federal-Way-WA-98003"), and nothing in the
 * words themselves says where one ends: "Way", "Place" and "Lake" end streets and cities alike, and a street can be
 * called "E St". So the city is the last word unless the link ends in one of these names (or, for a few words that
 * begin a city's name and never end a street's, the two last words: CITY_LEADS). Guessing by the kinds of street words
 * got more links wrong than it got right (the review of 2026-11-27), so this stays a list.
 *
 * Washington's list is the one flip opened with, the towns of King, Pierce and Snohomish counties and beyond. The other
 * states have their larger towns and the suburbs and beach towns flippers search most; a town not on the list keeps its
 * last word, as every town did before, and the address is still read from the page or the record where they give it.
 */
export const CITIES_OF_SEVERAL_WORDS: Record<string, string[]> = {
  WA: [
    "airway heights", "anderson island", "bainbridge island", "battle ground", "beaux arts", "benton city", "big lake", "birch bay", "black diamond", "bonney lake", "browns point", "brush prairie",
    "camano island", "castle rock", "clallam bay", "cle elum", "clear lake", "clyde hill", "college place", "coulee dam", "dash point", "deer harbor", "deer park", "des moines", "east olympia",
    "east wenatchee", "electric city", "elk plain", "fall city", "federal way", "fort lewis", "fox island", "friday harbor", "gig harbor", "gold bar", "grand coulee", "grand mound", "granite falls",
    "hunts point", "joint base lewis mcchord", "kettle falls", "la center", "la conner", "lake forest park", "lake stevens", "lake tapps", "liberty lake", "long beach", "loon lake", "lopez island",
    "maple valley", "medical lake", "mercer island", "mill creek", "moses lake", "mount vernon", "mountlake terrace", "neah bay", "newman lake", "nine mile falls", "normandy park", "north bend",
    "oak harbor", "ocean park", "ocean shores", "otis orchards", "pe ell", "point roberts", "port angeles", "port hadlock", "port ludlow", "port orchard", "port townsend", "royal city",
    "sedro woolley", "snoqualmie pass", "soap lake", "south bend", "south cle elum", "south hill", "south prairie", "spokane valley", "union gap", "university place", "vashon island", "walla walla",
    "west richland", "white center", "white salmon", "white swan", "yarrow point",
  ],
  AL: ["gulf shores", "orange beach", "mountain brook", "vestavia hills", "fort payne", "phenix city", "muscle shoals", "pell city", "spanish fort", "pleasant grove", "center point"],
  AK: ["eagle river", "north pole"],
  AZ: [
    "san tan valley", "queen creek", "fountain hills", "paradise valley", "lake havasu city", "bullhead city", "sun city", "sun city west", "apache junction", "casa grande", "sierra vista",
    "fort mohave", "san luis", "el mirage", "green valley", "oro valley", "show low", "rio rico", "gold canyon", "litchfield park", "saint johns",
  ],
  AR: ["little rock", "north little rock", "hot springs", "hot springs village", "fort smith", "pine bluff", "west memphis", "bella vista", "van buren", "siloam springs"],
  CA: [
    "los angeles", "san diego", "san jose", "san francisco", "long beach", "santa ana", "santa clarita", "santa rosa", "santa barbara", "santa monica", "santa clara", "santa cruz", "santa maria",
    "san bernardino", "san mateo", "san leandro", "san marcos", "san clemente", "san rafael", "san ramon", "san luis obispo", "san gabriel", "san pablo", "san bruno", "san dimas", "san jacinto",
    "san fernando", "san juan capistrano", "south san francisco", "el cajon", "el monte", "el centro", "el dorado hills", "el segundo", "el sobrante", "chula vista", "costa mesa", "garden grove",
    "huntington beach", "newport beach", "west covina", "rancho cucamonga", "rancho cordova", "rancho santa margarita", "rancho palos verdes", "rancho mirage", "rancho santa fe", "moreno valley",
    "fountain valley", "simi valley", "apple valley", "yucca valley", "lake elsinore", "lake forest", "thousand oaks", "palm springs", "palm desert", "cathedral city", "desert hot springs",
    "la habra", "la mesa", "la quinta", "la verne", "la puente", "la mirada", "la canada flintridge", "la crescenta", "laguna beach", "laguna niguel", "laguna hills", "laguna woods", "mission viejo",
    "aliso viejo", "dana point", "yorba linda", "buena park", "seal beach", "redondo beach", "manhattan beach", "hermosa beach", "culver city", "daly city", "union city", "foster city",
    "redwood city", "suisun city", "yuba city", "national city", "baldwin park", "monterey park", "menlo park", "rohnert park", "citrus heights", "beverly hills", "agoura hills", "chino hills",
    "diamond bar", "west hollywood", "west sacramento", "north highlands", "morgan hill", "pleasant hill", "walnut creek", "half moon bay", "grass valley", "mill valley", "scotts valley",
    "big bear lake", "big bear city", "lake arrowhead", "south lake tahoe", "palos verdes estates", "rolling hills", "san anselmo", "los gatos", "los altos", "los banos", "los alamitos",
    "paso robles", "morro bay", "grover beach", "pismo beach", "arroyo grande", "fair oaks", "elk grove", "indian wells", "twentynine palms", "hidden hills", "crescent city", "pacific grove",
    "pebble beach", "marina del rey", "west hills", "woodland hills", "sherman oaks", "studio city", "van nuys", "north hollywood", "canoga park", "granada hills", "porter ranch", "san pedro",
    "east palo alto", "palo alto", "mountain view", "santa fe springs", "huntington park", "bell gardens", "south gate", "east los angeles", "temple city", "south pasadena", "sun valley",
    "panorama city", "mission hills", "valley center", "spring valley", "lemon grove", "imperial beach", "solana beach", "del mar", "cardiff by the sea", "san ysidro", "lake isabella",
    "valley village", "castro valley", "el dorado", "los osos", "cameron park", "shingle springs", "ladera ranch", "trabuco canyon", "rancho mission viejo", "coto de caza", "saint helena",
  ],
  CO: [
    "colorado springs", "fort collins", "castle rock", "castle pines", "grand junction", "highlands ranch", "commerce city", "wheat ridge", "lone tree", "cherry hills village", "greenwood village",
    "steamboat springs", "glenwood springs", "canon city", "estes park", "pagosa springs", "fort morgan", "black forest", "crested butte", "woodland park", "federal heights", "mountain village",
  ],
  CT: [
    "new haven", "new britain", "new london", "west hartford", "east hartford", "new milford", "new canaan", "old saybrook", "south windsor", "west haven", "east haven", "north haven", "rocky hill",
    "old greenwich", "windsor locks", "east lyme", "east windsor", "north branford",
  ],
  DE: ["new castle", "rehoboth beach", "bethany beach", "fenwick island", "dewey beach", "ocean view"],
  FL: [
    "fort lauderdale", "fort myers", "fort myers beach", "fort pierce", "fort walton beach", "port saint lucie", "port charlotte", "port orange", "punta gorda", "cape coral", "coral springs",
    "coral gables", "palm bay", "palm beach", "west palm beach", "palm beach gardens", "royal palm beach", "palm coast", "palm harbor", "palm city", "pembroke pines", "pompano beach", "boca raton",
    "boynton beach", "delray beach", "deerfield beach", "daytona beach", "miami beach", "north miami", "north miami beach", "miami gardens", "miami lakes", "miami springs", "saint petersburg",
    "saint augustine", "saint cloud", "panama city", "panama city beach", "winter park", "winter haven", "winter garden", "winter springs", "lake worth", "lake worth beach", "lake mary",
    "lake wales", "lakewood ranch", "lake city", "haines city", "plant city", "dade city", "new port richey", "port richey", "new smyrna beach", "vero beach", "lehigh acres", "bonita springs",
    "marco island", "fernandina beach", "jacksonville beach", "neptune beach", "atlantic beach", "ponte vedra beach", "ponte vedra", "orange park", "green cove springs", "fleming island",
    "jensen beach", "hobe sound", "key west", "key largo", "big pine key", "spring hill", "land o lakes", "wesley chapel", "temple terrace", "apollo beach", "sun city center", "holmes beach",
    "anna maria", "north port", "rotonda west", "miramar beach", "santa rosa beach", "gulf breeze", "pensacola beach", "cocoa beach", "merritt island", "satellite beach", "indian harbour beach",
    "melbourne beach", "west melbourne", "lauderdale lakes", "lauderdale by the sea", "lighthouse point", "oakland park", "wilton manors", "cooper city", "south miami", "palmetto bay", "cutler bay",
    "florida city", "key biscayne", "bal harbour", "sunny isles beach", "altamonte springs", "orange city", "ormond beach", "flagler beach", "saint james city", "saint pete beach", "treasure island",
    "madeira beach", "indian rocks beach", "safety harbor", "tarpon springs", "port saint joe", "saint johns",
  ],
  GA: [
    "peachtree city", "peachtree corners", "johns creek", "sandy springs", "stone mountain", "warner robins", "east point", "college park", "union city", "saint simons island", "tybee island",
    "flowery branch", "fort oglethorpe", "pine mountain", "blue ridge", "lithia springs", "powder springs", "saint marys",
  ],
  HI: ["pearl city", "ewa beach", "kailua kona"],
  ID: ["coeur d alene", "idaho falls", "twin falls", "post falls", "sun valley", "mountain home", "hayden lake"],
  IL: [
    "des plaines", "arlington heights", "oak park", "oak lawn", "oak brook", "oak forest", "orland park", "orland hills", "tinley park", "downers grove", "glen ellyn", "west chicago",
    "elk grove village", "buffalo grove", "hoffman estates", "rolling meadows", "mount prospect", "park ridge", "highland park", "lake forest", "lake zurich", "lake in the hills", "crystal lake",
    "round lake", "round lake beach", "vernon hills", "west dundee", "east dundee", "carol stream", "homer glen", "chicago heights", "calumet city", "blue island", "evergreen park", "burr ridge",
    "western springs", "la grange", "la grange park", "river forest", "forest park", "melrose park", "franklin park", "elmwood park", "harwood heights", "north chicago", "east moline", "rock island",
    "east saint louis", "o fallon", "glen carbon", "granite city", "mount vernon", "saint charles",
  ],
  IN: ["fort wayne", "south bend", "terre haute", "west lafayette", "michigan city", "east chicago", "crown point", "new albany", "new castle", "new haven", "beech grove", "french lick"],
  IA: [
    "des moines", "west des moines", "cedar rapids", "cedar falls", "iowa city", "sioux city", "council bluffs", "fort dodge", "mason city", "le mars", "clear lake", "north liberty", "storm lake",
    "spirit lake",
  ],
  KS: ["kansas city", "overland park", "garden city", "dodge city", "junction city", "great bend", "arkansas city", "mission hills", "prairie village", "bonner springs", "fort scott", "council grove"],
  KY: ["bowling green", "fort thomas", "fort mitchell", "fort wright", "highland heights", "mount washington", "la grange"],
  LA: [
    "baton rouge", "new orleans", "lake charles", "bossier city", "morgan city", "new iberia", "west monroe", "denham springs", "saint rose", "saint bernard", "saint francisville",
    "saint martinville",
  ],
  ME: ["old orchard beach", "south portland", "cape elizabeth", "bar harbor", "presque isle", "old town", "boothbay harbor"],
  MD: [
    "silver spring", "ellicott city", "glen burnie", "college park", "ocean city", "ocean pines", "severna park", "chevy chase", "bel air", "owings mills", "fort washington", "upper marlboro",
    "oxon hill", "district heights", "capitol heights", "temple hills", "mount airy", "havre de grace", "white marsh", "middle river", "hunt valley", "takoma park", "saint charles", "saint michaels",
  ],
  MA: [
    "new bedford", "fall river", "north andover", "west springfield", "east longmeadow", "north attleboro", "south hadley", "jamaica plain", "hyde park", "west roxbury", "east boston",
    "south boston", "north reading", "north adams", "great barrington", "west bridgewater", "east bridgewater", "east falmouth", "north falmouth", "west yarmouth", "south yarmouth",
  ],
  MI: [
    "grand rapids", "ann arbor", "sterling heights", "rochester hills", "farmington hills", "royal oak", "saint clair shores", "bay city", "battle creek", "east lansing", "grosse pointe",
    "grosse pointe woods", "grosse pointe park", "grosse pointe farms", "grosse ile", "white lake", "commerce township", "west bloomfield", "bloomfield hills", "madison heights", "oak park",
    "allen park", "lincoln park", "harper woods", "grand blanc", "traverse city", "mount pleasant", "mount clemens", "auburn hills", "shelby township", "clinton township", "grand haven",
    "benton harbor", "saint joseph", "sault sainte marie", "port huron", "lake orion", "walled lake", "dearborn heights", "garden city", "saint clair", "saint johns",
  ],
  MN: [
    "saint paul", "saint cloud", "saint louis park", "brooklyn park", "brooklyn center", "eden prairie", "coon rapids", "maple grove", "apple valley", "inver grove heights", "cottage grove",
    "white bear lake", "grand rapids", "detroit lakes", "fergus falls", "north mankato", "new hope", "golden valley", "lino lakes", "forest lake", "prior lake", "mounds view", "arden hills",
    "falcon heights", "west saint paul", "south saint paul", "north saint paul", "vadnais heights", "elk river", "east grand forks", "grand marais", "saint michael", "saint peter",
  ],
  MS: ["ocean springs", "bay saint louis", "long beach", "pass christian", "olive branch", "horn lake"],
  MO: [
    "kansas city", "saint louis", "saint charles", "saint peters", "saint joseph", "saint ann", "lees summit", "blue springs", "jefferson city", "cape girardeau", "o fallon", "lake saint louis",
    "grain valley", "lake ozark", "osage beach", "poplar bluff", "excelsior springs", "maryland heights", "university city", "webster groves", "des peres", "town and country", "creve coeur",
    "saint robert",
  ],
  MT: ["great falls", "west yellowstone", "big sky", "miles city", "white sulphur springs", "columbia falls", "red lodge"],
  NE: ["north platte", "grand island", "south sioux city", "nebraska city", "la vista"],
  NV: ["las vegas", "north las vegas", "carson city", "boulder city", "incline village", "spring creek", "sun valley", "spanish springs"],
  NH: ["north conway", "north hampton", "new london", "new boston", "new ipswich", "west lebanon", "hampton falls"],
  NJ: [
    "jersey city", "atlantic city", "cherry hill", "toms river", "new brunswick", "east brunswick", "north brunswick", "south brunswick", "east orange", "west orange", "south orange", "fair lawn",
    "glen rock", "river edge", "little falls", "little silver", "long branch", "west long branch", "asbury park", "point pleasant", "point pleasant beach", "ocean city", "cape may",
    "cape may court house", "sea isle city", "ventnor city", "egg harbor township", "egg harbor city", "mays landing", "mount laurel", "mount holly", "haddon heights", "mount olive", "budd lake",
    "lake hopatcong", "basking ridge", "berkeley heights", "new providence", "scotch plains", "south plainfield", "north plainfield", "perth amboy", "south amboy", "old bridge", "east windsor",
    "west windsor", "princeton junction", "little egg harbor", "barnegat light", "beach haven", "ship bottom", "seaside heights", "seaside park", "bay head", "spring lake", "sea girt", "red bank",
    "fort lee", "palisades park", "cliffside park", "ridgefield park", "little ferry", "saddle brook", "saddle river", "upper saddle river", "glen ridge", "cedar grove", "west caldwell",
    "north caldwell", "new milford", "river vale", "park ridge", "woodcliff lake", "franklin lakes", "ho ho kus", "west new york", "union city", "north bergen", "rochelle park", "elmwood park",
    "east rutherford", "north arlington", "woodland park", "pompton lakes", "pompton plains", "lincoln park", "mountain lakes", "morris plains", "cedar knolls", "florham park",
  ],
  NM: ["las cruces", "santa fe", "rio rancho", "los lunas", "los alamos", "truth or consequences", "silver city", "white rock", "bosque farms", "sunland park"],
  NY: [
    "new york", "new rochelle", "white plains", "mount vernon", "staten island", "long island city", "east elmhurst", "jackson heights", "forest hills", "kew gardens", "richmond hill", "ozone park",
    "south ozone park", "howard beach", "rockaway park", "far rockaway", "fresh meadows", "little neck", "glen oaks", "floral park", "new hyde park", "garden city", "east meadow", "west hempstead",
    "franklin square", "valley stream", "long beach", "island park", "rockville centre", "east rockaway", "west babylon", "north babylon", "west islip", "east islip", "bay shore", "central islip",
    "port jefferson", "port jefferson station", "stony brook", "east setauket", "port washington", "great neck", "sea cliff", "glen cove", "glen head", "oyster bay", "cold spring harbor",
    "huntington station", "east northport", "kings park", "saint james", "lake grove", "lake ronkonkoma", "east patchogue", "center moriches", "east moriches", "mastic beach", "rocky point",
    "sound beach", "wading river", "east hampton", "sag harbor", "hampton bays", "shelter island", "saratoga springs", "glens falls", "niagara falls", "north tonawanda", "east aurora",
    "orchard park", "west seneca", "grand island", "east amherst", "spring valley", "new city", "pearl river", "west nyack", "valley cottage", "stony point", "port jervis", "new paltz", "hyde park",
    "wappingers falls", "hopewell junction", "cold spring", "croton on hudson", "dobbs ferry", "hastings on hudson", "sleepy hollow", "port chester", "rye brook", "mount kisco", "bedford hills",
    "pound ridge", "south salem", "north salem", "yorktown heights", "lake peekskill", "mohegan lake", "putnam valley", "east fishkill", "lake placid", "saranac lake", "watkins glen", "seneca falls",
    "penn yan", "east rochester", "west henrietta", "honeoye falls", "clifton park", "ballston spa", "east greenbush", "north greenbush", "green island", "ballston lake", "burnt hills", "round lake",
    "lake george", "lake luzerne", "fort edward", "hudson falls", "south glens falls",
  ],
  NC: [
    "winston salem", "chapel hill", "rocky mount", "kill devil hills", "kitty hawk", "nags head", "holly springs", "fuquay varina", "wake forest", "mount airy", "mount holly", "kings mountain",
    "black mountain", "blowing rock", "boiling springs", "southern pines", "carolina beach", "kure beach", "wrightsville beach", "oak island", "ocean isle beach", "sunset beach", "holden beach",
    "surf city", "emerald isle", "morehead city", "atlantic beach", "new bern", "elizabeth city", "roanoke rapids", "mint hill", "indian trail", "fort bragg", "spring lake", "hope mills",
    "pine knoll shores",
  ],
  ND: ["west fargo", "grand forks", "devils lake", "valley city"],
  OH: [
    "cleveland heights", "shaker heights", "university heights", "north olmsted", "north royalton", "north ridgeville", "north canton", "upper arlington", "grove city", "canal winchester",
    "new albany", "lewis center", "west chester", "west carrollton", "huber heights", "yellow springs", "mount vernon", "cuyahoga falls", "broadview heights", "mayfield heights", "garfield heights",
    "maple heights", "bedford heights", "south euclid", "east cleveland", "rocky river", "bay village", "avon lake", "sheffield lake", "olmsted falls", "seven hills", "middleburg heights",
    "brook park", "fairview park", "chagrin falls", "gates mills", "hunting valley", "pepper pike", "moreland hills", "east liverpool", "saint clairsville", "port clinton", "put in bay",
    "saint marys",
  ],
  OK: ["oklahoma city", "broken arrow", "midwest city", "del city", "the village", "sand springs", "ponca city"],
  OR: [
    "lake oswego", "west linn", "oregon city", "grants pass", "klamath falls", "the dalles", "hood river", "cannon beach", "lincoln city", "coos bay", "north bend", "happy valley", "forest grove",
    "cottage grove", "junction city", "sweet home", "black butte ranch", "la pine", "la grande", "baker city", "white city", "central point", "eagle point", "gold beach", "depoe bay",
    "rockaway beach",
  ],
  PA: [
    "state college", "king of prussia", "upper darby", "bryn mawr", "west chester", "new hope", "blue bell", "fort washington", "plymouth meeting", "elkins park", "new holland", "mount joy",
    "camp hill", "new cumberland", "east stroudsburg", "jim thorpe", "bethel park", "upper saint clair", "cranberry township", "west mifflin", "north huntingdon", "new kensington", "lower burrell",
    "glen mills", "drexel hill", "newtown square", "chadds ford", "kennett square", "west grove", "spring city", "east norriton", "bala cynwyd", "huntingdon valley", "feasterville trevose",
    "fairless hills", "new britain", "willow grove", "red lion", "east berlin", "new oxford", "glen rock", "spring grove", "seven valleys", "mount wolf", "lake harmony", "lake ariel", "saint marys",
  ],
  RI: ["east providence", "north providence", "north kingstown", "south kingstown", "east greenwich", "west warwick", "block island", "wood river junction", "north smithfield", "central falls"],
  SC: [
    "myrtle beach", "north myrtle beach", "mount pleasant", "north charleston", "hilton head island", "rock hill", "fort mill", "surfside beach", "murrells inlet", "little river", "pawleys island",
    "isle of palms", "sullivans island", "james island", "johns island", "goose creek", "west columbia", "lake wylie", "travelers rest", "fountain inn", "indian land", "kiawah island",
    "seabrook island", "folly beach", "edisto island",
  ],
  SD: ["sioux falls", "rapid city", "north sioux city", "box elder", "black hawk", "hot springs"],
  TN: [
    "johnson city", "mount juliet", "spring hill", "la vergne", "pigeon forge", "lenoir city", "signal mountain", "lookout mountain", "white house", "oak ridge", "mountain city", "old hickory",
    "thompsons station", "college grove", "chapel hill", "pleasant view",
  ],
  TX: [
    "san antonio", "el paso", "fort worth", "corpus christi", "grand prairie", "san marcos", "san angelo", "round rock", "cedar park", "league city", "sugar land", "missouri city", "texas city",
    "the woodlands", "college station", "north richland hills", "richland hills", "haltom city", "white settlement", "flower mound", "highland village", "the colony", "little elm", "cedar hill",
    "glenn heights", "farmers branch", "university park", "highland park", "balch springs", "red oak", "mineral wells", "wichita falls", "big spring", "del rio", "eagle pass", "port arthur",
    "port lavaca", "port aransas", "south padre island", "rio grande city", "la porte", "la marque", "deer park", "jersey village", "new braunfels", "live oak", "universal city", "fair oaks ranch",
    "spring branch", "canyon lake", "horseshoe bay", "marble falls", "dripping springs", "bee cave", "liberty hill", "lago vista", "point venture", "harker heights", "copperas cove", "fort hood",
    "fort bliss", "horizon city", "royse city", "the hills", "lake jackson", "west lake hills", "sunset valley", "lake dallas", "hickory creek",
  ],
  UT: [
    "salt lake city", "west valley city", "west jordan", "south jordan", "saint george", "cedar city", "park city", "american fork", "pleasant grove", "spanish fork", "eagle mountain",
    "saratoga springs", "cottonwood heights", "north salt lake", "south salt lake", "west haven", "north ogden", "south ogden", "west point", "north logan", "heber city", "brigham city",
    "cedar hills", "santa clara", "la verkin",
  ],
  VT: ["south burlington", "white river junction", "saint albans", "saint johnsbury", "essex junction", "west dover", "manchester center", "bellows falls", "north bennington"],
  VA: [
    "virginia beach", "newport news", "falls church", "fort belvoir", "colonial heights", "front royal", "glen allen", "north chesterfield", "south chesterfield", "fairfax station", "lake ridge",
    "dale city", "west point", "colonial beach", "great falls",
  ],
  WV: ["charles town", "white sulphur springs", "berkeley springs", "south charleston", "saint albans", "point pleasant", "harpers ferry"],
  WI: [
    "green bay", "eau claire", "fond du lac", "la crosse", "west allis", "menomonee falls", "sun prairie", "new berlin", "oak creek", "south milwaukee", "fox point", "whitefish bay", "brown deer",
    "river hills", "mount pleasant", "stevens point", "wisconsin rapids", "wisconsin dells", "lake geneva", "lake delton", "chippewa falls", "black river falls", "sheboygan falls", "port washington",
    "cedar grove", "two rivers", "sturgeon bay", "fish creek", "egg harbor", "sister bay", "little chute", "de pere", "de forest", "fort atkinson", "beaver dam", "elm grove", "big bend",
    "hales corners", "cottage grove", "cross plains", "mount horeb",
  ],
  WY: ["rock springs", "green river", "teton village", "pine bluffs"],
};

/**
 * Words that begin a city's name: for a town of two words on no list, the city is those two words only where the
 * word before them clearly ends the street (STREET_KINDS: "…-Oak-Ave-Fort-Smalltown"). A street can be named Fort or New
 * itself ("4502 N Fort, Tacoma"; "APT NEW"), so never after a compass word alone or a unit's word. Not "St": a street's
 * own word ("Main St").
 */
export const CITY_LEADS = new Set(["san", "santa", "los", "las", "el", "fort", "saint", "mount", "new"]);

/**
 * A city's words as the lists hold them: lower case, "St" read as "saint" and "Ste" as "sainte" wherever they stand
 * ("St Louis" is "saint louis", "Port St Lucie" is "port saint lucie"), "Mt" and "Ft" as "mount" and "fort" at the start.
 * Only ever compared with the lists: a street's own "St" before a one-word city makes no listed name.
 */
export function cityKey(words: string[]): string {
  const w = words.map((x) => x.toLowerCase().replace(/[.']/g, "")).map((x) => (x === "st" ? "saint" : x === "ste" ? "sainte" : x));
  if (w[0] === "mt") w[0] = "mount";
  if (w[0] === "ft") w[0] = "fort";
  return w.join(" ");
}

/** Words that end a street's name (its kind): where one stands right before a word that only begins a city's name, the city starts there. */
export const STREET_KINDS = new Set([
  "st", "street", "ave", "avenue", "rd", "road", "dr", "drive", "blvd", "boulevard", "way", "ln", "lane", "ct", "court", "pl", "place", "plz", "plaza",
  "ter", "terrace", "cir", "circle", "pkwy", "parkway", "hwy", "highway", "trl", "trail",
]);
