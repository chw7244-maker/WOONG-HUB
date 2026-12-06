// Xbox Live Title IDs for the base games, including the Windows 10 edition of A Plague Tale.
// These artwork overrides do not link Steam accounts or modify a saved game.
const xboxGameHeaders: Readonly<Partial<Record<string, string>>> = {
  '1769971395': 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1903340/be3305b02d4db0dffa3458537118423bf2792d7e/header.jpg?t=1794930905',
  '1686368600': 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/752590/header.jpg?t=1784712345',
  '2079757188': 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2483190/dc8c726b556e7721c4307e6734a7a573adc1c0e0/header_alt_assets_6.jpg?t=1796237970',
  '2105342780': 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/962130/header.jpg?t=1768264530',
};

export function xboxGameHeader(titleId?: string): string | undefined {
  return titleId && Object.hasOwn(xboxGameHeaders, titleId) ? xboxGameHeaders[titleId] : undefined;
}
