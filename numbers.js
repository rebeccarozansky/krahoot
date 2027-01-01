// Closest guess wins. Every value was checked against its source on December 31, 2026.
export const numbers = [
  {
    topic: 'North Carolina', value: 7_700_000, unit: 'pigs',
    prompt: 'How many pigs were on North Carolina farms on December 1, 2026?',
    source: 'https://esmis.nal.usda.gov/sites/default/release-files/796209/hgpg1226_0.pdf',
  },
  {
    topic: 'North Carolina', value: 1_886_000_000, unit: 'pounds',
    prompt: 'How many pounds of sweet potatoes did North Carolina grow in 2025?',
    source: 'https://esmis.nal.usda.gov/sites/default/release-files/795772/vegean26.txt',
  },
  {
    topic: 'North Carolina', value: 11_290_301, unit: 'people',
    prompt: 'How many people lived in North Carolina in July 2026?',
    source: 'https://www2.census.gov/programs-surveys/popest/datasets/2020-2026/state/totals/NST-EST2026-ALLDATA.csv',
  },
  {
    topic: 'North Carolina', value: 910_584, unit: 'people',
    prompt: 'How many people went to the 2026 North Carolina State Fair?',
    source: 'https://www.ncagr.gov/news/press-releases/2026/10/26/2026-nc-state-fair-finishes-strong-run',
  },
  {
    topic: 'North Carolina', value: 11_527_939, unit: 'visits',
    prompt: 'How many visits did Great Smoky Mountains National Park get in 2025, in both states?',
    source: 'https://www.nps.gov/orgs/1207/03-13-26-2025-visitation-statsitics.htm',
  },
  {
    topic: 'North Carolina', value: 53_574_392, unit: 'passengers',
    prompt: 'How many passengers got on or off planes at Charlotte\'s airport in 2025?',
    source: 'https://assets.ctfassets.net/jaw4bomip9l3/1Brp07X2UP2OKt7YYFM6TY/e733af9daca18ab4aae8e1aa1b7800d0/December_2025_Airline_Activity_Report.pdf',
  },
  {
    topic: 'North Carolina', value: 250, unit: 'rooms',
    prompt: 'How many rooms are in the Biltmore House?',
    source: 'https://www.biltmore.com/wp-content/uploads/2019/07/FactSheet_BiltmoreBytheNumbers.pdf',
  },
  {
    topic: 'North Carolina', value: 120, unit: 'feet',
    prompt: 'How many feet did the Wright brothers\' first powered flight travel?',
    source: 'https://www.nps.gov/places/3-four-powered-flights.htm',
  },
  {
    topic: 'North Carolina', value: 1_788, unit: 'points',
    prompt: 'How many points did Michael Jordan score in his UNC career?',
    source: 'https://goheels.com/news/2020/4/19/mens-basketball-michael-jordan-carolina-basketball-facts',
  },
  {
    topic: 'North Carolina', value: 34, unit: 'degrees below zero',
    prompt: 'How many degrees below zero (Fahrenheit) was North Carolina\'s coldest temperature ever recorded?',
    source: 'https://climate.ncsu.edu/2015/01/nc-extremes-the-coldest-day-redefined-records/',
  },
  {
    topic: 'New Year', value: 12_350, unit: 'pounds',
    prompt: 'How many pounds does this year\'s Times Square ball weigh?',
    source: 'https://www.timessquarenyc.org/nye/nye-history-times-square-ball',
  },
  {
    topic: 'New Year', value: 100, unit: 'bulbs',
    prompt: 'How many light bulbs were on the first Times Square ball, in 1907?',
    source: 'https://www.timessquarenyc.org/nye/nye-history-times-square-ball',
  },
];
