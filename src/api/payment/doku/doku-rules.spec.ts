import { dokuSettlementDate } from './doku-settlement';
import { dokuBuyerName, dokuItemName } from './doku-text';

// Every character DOKU's sandbox accepted in an item name on 2026-12-12.
const ACCEPTED_ITEM = /^[a-zA-Z0-9.\-/+,=_:'@%() ]+$/;

describe('dokuItemName', () => {
  it.each([
    ['UI & UX', 'UI dan UX'],
    ['Kelas "A"', 'Kelas A'],
    ['Kelas #1', 'Kelas 1'],
    ['Siap kerja?!', 'Siap kerja'],
    ['A | B', 'A B'],
    ['A – B', 'A - B'],
    ['Café', 'Cafe'],
    ['Kelas 🚀', 'Kelas'],
    ["A.b-c/d+e,f=g_h:i'j@k%l(m)", "A.b-c/d+e,f=g_h:i'j@k%l(m)"],
    ['🚀🚀', 'Produk'],
    ['???', 'Produk'],
    ['...', 'Produk'],
    ['日本語', 'Produk'],
    ['', 'Produk'],
    ['Baris\nbaru\tlagi', 'Baris baru lagi'],
  ])('sends %j as %j', (title, expected) => {
    expect(dokuItemName(title)).toBe(expected);
    expect(dokuItemName(title)).toMatch(ACCEPTED_ITEM);
  });

  it('stays within the length DOKU accepts', () => {
    expect(dokuItemName('&'.repeat(300)).length).toBeLessThanOrEqual(256);
    expect(dokuItemName('a'.repeat(300))).toHaveLength(255);
  });
});

describe('dokuBuyerName', () => {
  it.each([
    ['José', 'Jose'],
    ['Budi & Ani', 'Budi dan Ani'],
    ["M. Nur'aini", "M. Nur'aini"],
    ['Budi 2', 'Budi 2'],
    ['Siti_Aminah', 'Siti Aminah'],
    ['🙂', 'Pembeli'],
  ])('sends %j as %j', (name, expected) => {
    expect(dokuBuyerName(name)).toBe(expected);
  });
});

describe('dokuSettlementDate', () => {
  it.each([
    // Friday 2026-12-11.
    ['VIRTUAL_ACCOUNT_BCA', '2026-12-11T03:00:00Z', '2026-12-15'],
    ['QRIS', '2026-12-11T03:00:00Z', '2026-12-14'],
    // Monday to Friday, then the fallback of four working days.
    ['VIRTUAL_ACCOUNT_BNI', '2026-12-07T03:00:00Z', '2026-12-08'],
    ['SOMETHING_NEW', '2026-12-11T03:00:00Z', '2026-12-17'],
    [null, '2026-12-07T03:00:00Z', '2026-12-11'],
    // Saturday and Sunday both count from the next working day.
    ['QRIS', '2026-12-12T03:00:00Z', '2026-12-14'],
    ['QRIS', '2026-12-13T03:00:00Z', '2026-12-14'],
    // 18:00 UTC on Thursday is already Friday in Jakarta.
    ['QRIS', '2026-12-10T18:00:00Z', '2026-12-14'],
    ['QRIS', '2026-12-31T03:00:00Z', '2027-01-01'],
  ])('settles %s paid at %s on %s', (channel, paidAt, expected) => {
    expect(dokuSettlementDate(channel, new Date(paidAt))).toBe(expected);
  });
});
