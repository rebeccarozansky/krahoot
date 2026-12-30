import { tiers } from './public/rules.js';

export function normalize(text) {
  return text.normalize('NFKD').toLowerCase().replace(/^\s*the\s+/, '')
    .replace(/[\p{M}\s'’.]/gu, '').replace(/(?<=\p{L})-/gu, '');
}

// Each row is a tier, common through legendary. Pipes separate accepted spellings.
function question(topic, prompt, ...rows) {
  if (rows.length !== tiers.length) throw new Error(`Missing tier: ${prompt}`);
  const answers = new Map();
  const groups = rows.map((row, tier) => row.split(',').map(entry => {
    const names = entry.trim().split('|');
    const answer = { text: names[0], tier, points: tiers[tier].points };
    for (const name of names) {
      const key = normalize(name);
      if (!key || (answers.has(key) && answers.get(key) !== answer)) {
        throw new Error(`Invalid or duplicate answer "${name}" for ${prompt}`);
      }
      answers.set(key, answer);
    }
    return answer;
  }));
  return { topic, prompt, answers, groups };
}

export const questions = [
  question('Geography', 'Name a US state.',
    'California|CA, Texas|TX, Florida|FL, New York|NY|New York State, Hawaii|HI, Alaska|AK',
    'Washington|WA|Washington State, Nevada|NV, Colorado|CO, Georgia|GA, Ohio|OH, Illinois|IL, Arizona|AZ, Pennsylvania|PA, Michigan|MI, New Jersey|NJ, Alabama|AL',
    'Oregon|OR, Virginia|VA, North Carolina|NC, South Carolina|SC, Massachusetts|MA, Louisiana|LA, Tennessee|TN, Utah|UT, Minnesota|MN, Wisconsin|WI, Indiana|IN, Kansas|KS',
    'Mississippi|MS, Missouri|MO, Maryland|MD, Iowa|IA, Kentucky|KY, Oklahoma|OK, Arkansas|AR, Maine|ME, New Mexico|NM, Montana|MT, Idaho|ID, Nebraska|NE',
    'Delaware|DE, Rhode Island|RI, Wyoming|WY, Vermont|VT, North Dakota|ND, South Dakota|SD, Connecticut|CT, New Hampshire|NH, West Virginia|WV'),
  question('Geography', 'Name a country in South America.',
    'Brazil|Brasil, Argentina',
    'Peru, Chile, Colombia',
    'Venezuela, Ecuador, Bolivia',
    'Paraguay, Uruguay',
    'Guyana, Suriname|Surinam'),
  question('Geography', 'Name a country in Africa.',
    'Egypt, South Africa, Nigeria, Kenya, Morocco',
    'Ghana, Ethiopia, Madagascar, Algeria, Sudan, Somalia, Tanzania, Zimbabwe, Libya',
    'Tunisia, Uganda, Rwanda, Cameroon, Zambia, Senegal, Mali, Democratic Republic of the Congo|DRC|DR Congo|Congo Kinshasa|Democratic Republic of Congo, Angola, Niger, Chad, Ivory Coast|Cote d Ivoire',
    'Botswana, Namibia, Mozambique, Burkina Faso, South Sudan, Republic of the Congo|Congo|Congo Brazzaville|Republic of Congo, Liberia, Sierra Leone, Malawi, Mauritius, Benin, Guinea, Gambia',
    'Seychelles, Eritrea, Cabo Verde|Cape Verde, Mauritania, Djibouti, Comoros, Sao Tome and Principe|Sao Tome e Principe, Equatorial Guinea, Eswatini|Swaziland, Lesotho, Guinea-Bissau, Togo, Burundi, Central African Republic|CAR, Gabon'),
  question('Geography', 'Name a province or territory of Canada.',
    'Ontario|ON, Quebec|QC',
    'British Columbia|BC, Alberta|AB',
    'Manitoba|MB, Nova Scotia|NS, Saskatchewan|SK',
    'Yukon|Yukon Territory|YT, New Brunswick|NB, Newfoundland and Labrador|Newfoundland|NL',
    'Nunavut|NU, Northwest Territories|NWT|NT, Prince Edward Island|PEI|PE'),

  question('Science', 'Name a planet in our solar system.',
    'Earth, Mars',
    'Jupiter, Saturn',
    'Venus',
    'Mercury, Neptune',
    'Uranus'),
  question('Science', 'Name a chemical element.',
    'Hydrogen|H, Oxygen|O, Carbon|C, Gold|Au, Iron|Fe, Helium|He, Silver|Ag',
    'Aluminum|Aluminium|Al, Calcium|Ca, Chlorine|Cl, Copper|Cu, Lead|Pb, Lithium|Li, Magnesium|Mg, Mercury|Hg, Neon|Ne, Nitrogen|N, Platinum|Pt, Potassium|K, Silicon|Si, Sodium|Na, Sulfur|Sulphur|S, Uranium|U, Zinc|Zn',
    'Argon|Ar, Arsenic|As, Barium|Ba, Boron|B, Bromine|Br, Chromium|Cr, Cobalt|Co, Fluorine|F, Iodine|I, Krypton|Kr, Manganese|Mn, Nickel|Ni, Phosphorus|P, Plutonium|Pu, Radium|Ra, Radon|Rn, Tin|Sn, Titanium|Ti, Tungsten|W, Xenon|Xe',
    'Antimony|Sb, Beryllium|Be, Bismuth|Bi, Cadmium|Cd, Cesium|Caesium|Cs, Francium|Fr, Gallium|Ga, Germanium|Ge, Iridium|Ir, Molybdenum|Mo, Neodymium|Nd, Neptunium|Np, Osmium|Os, Palladium|Pd, Polonium|Po, Rubidium|Rb, Scandium|Sc, Selenium|Se, Strontium|Sr, Thorium|Th, Vanadium|V, Yttrium|Y, Zirconium|Zr',
    'Actinium|Ac, Americium|Am, Astatine|At, Berkelium|Bk, Bohrium|Bh, Californium|Cf, Cerium|Ce, Copernicium|Cn, Curium|Cm, Darmstadtium|Ds, Dubnium|Db, Dysprosium|Dy, Einsteinium|Es, Erbium|Er, Europium|Eu, Fermium|Fm, Flerovium|Fl, Gadolinium|Gd, Hafnium|Hf, Hassium|Hs, Holmium|Ho, Indium|In, Lanthanum|La, Lawrencium|Lr, Livermorium|Lv, Lutetium|Lu, Meitnerium|Mt, Mendelevium|Md, Moscovium|Mc, Nihonium|Nh, Niobium|Nb, Nobelium|No, Oganesson|Og, Praseodymium|Pr, Promethium|Pm, Protactinium|Pa, Rhenium|Re, Rhodium|Rh, Roentgenium|Rg, Ruthenium|Ru, Rutherfordium|Rf, Samarium|Sm, Seaborgium|Sg, Tantalum|Ta, Technetium|Tc, Tellurium|Te, Tennessine|Ts, Terbium|Tb, Thallium|Tl, Thulium|Tm, Ytterbium|Yb'),
  question('Science', 'Name one of the eight living species of bear.',
    'Polar bear|Polar, Giant panda|Panda|Panda bear|Giant panda bear',
    'Brown bear|Grizzly bear|Grizzly|Brown|Kodiak bear|Kodiak',
    'American black bear|Black bear|American black|Black|North American black bear',
    'Sun bear|Malayan sun bear|Sun, Sloth bear|Sloth',
    'Spectacled bear|Andean bear|Spectacled|Andean, Asian black bear|Asiatic black bear|Moon bear|Himalayan black bear|Asiatic black|Asian black'),
  question('Science', 'Name one of the five oceans.',
    'Pacific|Pacific Ocean',
    'Atlantic|Atlantic Ocean',
    'Indian|Indian Ocean',
    'Arctic|Arctic Ocean',
    'Southern|Southern Ocean|Antarctic|Antarctic Ocean|Austral Ocean'),

  question('Symbols', 'Name a letter of the Greek alphabet.',
    'Alpha|α, Beta|β, Delta|δ, Omega|ω, Pi|π',
    'Gamma|γ, Sigma|σ|ς, Theta|θ, Phi|φ',
    'Lambda|λ, Mu|μ, Epsilon|ε, Zeta|ζ, Chi|χ',
    'Kappa|κ, Tau|τ, Omicron|ο, Rho|ρ, Psi|ψ',
    'Nu|ν, Eta|η, Iota|ι, Xi|ξ, Upsilon|υ'),
  question('Symbols', 'Name an animal in the Chinese zodiac.',
    'Dragon, Tiger, Rat|Mouse',
    'Rabbit|Hare|Bunny, Horse, Snake',
    'Monkey, Dog, Pig|Boar',
    'Ox|Bull|Cow, Goat|Sheep|Ram',
    'Rooster|Chicken|Cock'),
  question('Symbols', 'Name a Western zodiac sign.',
    'Leo, Aries, Pisces',
    'Gemini, Cancer, Scorpio',
    'Taurus, Libra, Virgo',
    'Aquarius, Capricorn',
    'Sagittarius'),
  question('Symbols', 'Name a code word from the NATO phonetic alphabet.',
    'Alfa|Alpha, Bravo, Charlie, Delta',
    'Echo, Foxtrot, Tango, Zulu, Oscar',
    'Golf, Hotel, India, Mike, Romeo, Whiskey|Whisky, X-ray',
    'Juliett|Juliet, Kilo, Lima, Papa, Sierra, Victor',
    'November, Quebec, Uniform, Yankee'),

  question('Play', 'Name a chess piece.',
    'King, Queen',
    'Pawn',
    'Knight|Horse',
    'Bishop',
    'Rook|Castle'),
  question('Play', 'Name a city that hosted the Summer Olympics from 1896 to 2024.',
    'Paris, Tokyo, London, Athens, Los Angeles|LA',
    'Beijing, Rio de Janeiro|Rio, Sydney, Atlanta, Barcelona',
    'Rome, Berlin, Moscow, Seoul, Montreal, Munich',
    'Mexico City, Amsterdam, Melbourne, Stockholm, St. Louis|Saint Louis',
    'Antwerp|Antwerpen, Helsinki'),
  question('Play', 'Name an NBA team.',
    'Los Angeles Lakers|Lakers|LA Lakers, Golden State Warriors|Warriors|GSW, Chicago Bulls|Bulls, Boston Celtics|Celtics',
    'New York Knicks|Knicks|NY Knicks, Miami Heat|Heat, Brooklyn Nets|Nets, Dallas Mavericks|Mavericks|Mavs, Toronto Raptors|Raptors, Philadelphia 76ers|76ers|Sixers|Philly Sixers',
    'Denver Nuggets|Nuggets, Phoenix Suns|Suns, Cleveland Cavaliers|Cavaliers|Cavs, Milwaukee Bucks|Bucks, LA Clippers|Los Angeles Clippers|Clippers, Houston Rockets|Rockets, San Antonio Spurs|Spurs',
    'Oklahoma City Thunder|OKC Thunder|Thunder, Orlando Magic|Magic, Detroit Pistons|Pistons, Memphis Grizzlies|Grizzlies, Minnesota Timberwolves|Timberwolves|Wolves, Utah Jazz|Jazz, Atlanta Hawks|Hawks',
    'New Orleans Pelicans|Pelicans, Charlotte Hornets|Hornets, Indiana Pacers|Pacers, Portland Trail Blazers|Trail Blazers|Blazers, Washington Wizards|Wizards, Sacramento Kings|Kings'),
  question('Play', "Name a country that won the men's soccer World Cup from 1930 to 2022.",
    'Brazil|Brasil, Argentina',
    'France, Germany|West Germany',
    'England, Italy',
    'Spain',
    'Uruguay'),

  question('Everyday', 'Name a fruit you can eat.',
    'Apple, Banana, Orange, Grape|Grapes, Strawberry|Strawberries, Watermelon',
    'Pineapple, Mango, Kiwi|Kiwifruit, Pear, Peach, Cherry|Cherries, Lemon, Blueberry|Blueberries, Raspberry|Raspberries, Melon, Lime, Coconut',
    'Plum, Blackberry|Blackberries, Grapefruit, Tangerine, Mandarin|Mandarin orange, Apricot, Pomegranate, Dragon fruit|Pitaya|Pitahaya, Papaya, Passion fruit, Guava, Cantaloupe|Rockmelon, Honeydew|Honeydew melon, Fig, Cranberry|Cranberries, Tomato, Avocado, Date, Nectarine, Clementine, Raisin',
    'Lychee|Litchi, Star fruit|Carambola, Persimmon, Durian, Jackfruit, Kumquat, Olive, Quince, Blackcurrant, Redcurrant, Mulberry|Mulberries, Tamarind, Satsuma, Pomelo|Pummelo, Acai|Acai berry, Breadfruit, Gooseberry|Gooseberries, Currant, Prune, Elderberry|Elderberries, Cucumber, Pumpkin, Bell pepper, Plantain, Damson, Yuzu',
    'Rambutan, Cherimoya, Soursop, Mangosteen, Feijoa|Pineapple guava, Longan, Loquat, Kiwano|Horned melon, Jujube, Pawpaw, Medlar, Sapodilla, Salak|Snake fruit, Buddha’s hand, Calamansi, Custard apple, Sugar apple, Amla, Cloudberry|Cloudberries, Boysenberry|Boysenberries, Prickly pear, Huckleberry|Huckleberries, Goji berry|Goji, Loganberry|Loganberries, Lingonberry|Lingonberries, Bilberry|Bilberries, Jabuticaba|Jaboticaba, Ackee, Miracle fruit, Noni, Rose apple, Tangelo, Ugli fruit, Muskmelon, Citron, Bergamot, Grapple, Physalis|Cape gooseberry|Goldenberry, Santol, Black sapote, Mamey sapote'),
  question('Everyday', 'Name a musical instrument.',
    'Guitar, Piano, Drums|Drum|Drum kit|Drum set, Violin|Fiddle, Flute',
    'Trumpet, Saxophone|Sax, Clarinet, Cello, Bass|Bass guitar, Ukulele|Ukelele|Uke, Harp, Electric guitar, Keyboard, Acoustic guitar',
    'Trombone, Viola, Oboe, Recorder, Banjo, Triangle, Tambourine, Xylophone, Harmonica, French horn|Horn, Double bass|Upright bass, Organ|Pipe organ, Accordion, Bongos|Bongo, Cymbals|Cymbal, Maracas|Maraca, Mandolin, Snare drum, Bass drum, Synthesizer|Synth, Tuba',
    'Bassoon, Piccolo, Marimba, Castanets, Bagpipes|Bagpipe, Gong, Ocarina, Kazoo, Timpani|Kettledrum, Sitar, Pan flute|Panpipes, Didgeridoo|Didjeridu, Glockenspiel, Lute, Harpsichord, Steel drum|Steelpan, Cowbell, Euphonium, Balalaika, Cornet, Electric bass, Djembe, Viola da gamba, Lyre, Conga|Congas, Bugle, Theremin, Chimes, Tenor saxophone, Alto saxophone, Baritone saxophone, Soprano saxophone, Bass clarinet',
    'Hurdy-gurdy, Erhu, Guzheng, Koto, Shamisen, Sarod, Kalimba|Thumb piano, Celesta|Celeste, Melodica, Contrabassoon, Hang drum|Hang, Handpan, Ondes Martenot, Chapman stick, Mbira, Vibraphone, Crumhorn, Autoharp, Zither, Dulcimer, Hammered dulcimer, Dizi, Shakuhachi, Bass flute, Cor anglais|English horn, Tabla, Clavichord, Cajon, Rainstick, Concertina, Tin whistle|Penny whistle, Soprano recorder, Alto flute, Flugelhorn, Sousaphone, Bouzouki, Oud, Pipa, Kora, Stylophone, Taiko, Jaw harp, Keytar, Alphorn, Waterphone, Charango, Bandoneon, Viola d amore, Bansuri, Veena, Guiro, Vuvuzela'),
  question('Everyday', 'Name a two-digit prime number.',
    '11|eleven, 13|thirteen, 17|seventeen',
    '19|nineteen, 23|twenty three, 29|twenty nine, 31|thirty one',
    '37|thirty seven, 41|forty one, 43|forty three, 47|forty seven, 97|ninety seven',
    '53|fifty three, 59|fifty nine, 61|sixty one, 67|sixty seven, 71|seventy one',
    '73|seventy three, 79|seventy nine, 83|eighty three, 89|eighty nine'),
  question('Everyday', 'Name a month of the year.',
    'January|Jan, December|Dec',
    'June|Jun, July|Jul, February|Feb',
    'October|Oct, March|Mar, May',
    'April|Apr, August|Aug',
    'September|Sep|Sept, November|Nov'),
];

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function deal(count) {
  const topics = Object.values(Object.groupBy(questions, q => q.topic)).map(shuffle);
  const deck = [];
  while (deck.length < count) {
    // Draw once from each topic before returning to the same subject.
    for (const topic of shuffle(topics)) deck.push(topic.pop());
  }
  return deck.slice(0, count);
}
