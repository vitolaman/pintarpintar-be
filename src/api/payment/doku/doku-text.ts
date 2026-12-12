// DOKU refuses the whole payment over one character it does not accept, and
// its documentation does not list them. These rules come from its sandbox
// (2026-12-12): item names allow `a-z A-Z 0-9 . - / + , = _ : ' @ % ( )` and
// spaces, up to 256 characters; buyer names refuse symbols and accents.
const ITEM_NAME_MAX = 255;
const BUYER_NAME_MAX = 255;

export function dokuItemName(title: string): string {
  return (
    plain(title, /[^a-zA-Z0-9.\-/+,=_:'@%() ]/g, ITEM_NAME_MAX) || 'Produk'
  );
}

export function dokuBuyerName(name: string): string {
  return plain(name, /[^a-zA-Z0-9.' ]/g, BUYER_NAME_MAX) || 'Pembeli';
}

function plain(text: string, refused: RegExp, maximum: number): string {
  const cleaned = text
    // Splits an accented letter into the letter and a mark the rule removes.
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‐-―]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/&/g, ' dan ')
    .replace(refused, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maximum)
    .trim();
  // Punctuation alone names nothing.
  return /[a-zA-Z0-9]/.test(cleaned) ? cleaned : '';
}
