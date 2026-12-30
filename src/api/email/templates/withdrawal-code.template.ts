import {
  greeting,
  infoRows,
  paragraph,
  plain,
  rupiah,
  smallPrint,
  strong,
  wib,
} from './layout';
import type { WithdrawalCodeEmail } from './payloads';
import type { EmailTemplate } from './template';

export const withdrawalCode: EmailTemplate<WithdrawalCodeEmail> = (
  withdrawal,
) => {
  if (!withdrawal.code) {
    throw new Error('the withdrawal code was already removed');
  }
  const until = wib(withdrawal.expires_at);
  const code = strong(withdrawal.code);
  return {
    subject: 'Kode verifikasi penarikan saldo Pintar Pintar',
    title: 'Kode verifikasi penarikan saldo',
    preheader: `Kode berlaku sampai ${until}. Jangan bagikan kode ini.`,
    blocks: [
      greeting(withdrawal.owner_name),
      plain(
        `Masukkan kode ini untuk menyelesaikan penarikan saldo dari ${withdrawal.store_name}:`,
      ),
      paragraph(
        `<span style="font-size:28px;letter-spacing:6px">${code.html}</span>`,
        code.text,
      ),
      infoRows([
        ['Jumlah penarikan', rupiah(withdrawal.amount)],
        ['Dana diterima', rupiah(withdrawal.amount - withdrawal.fee_amount)],
        [
          'Rekening tujuan',
          `${withdrawal.bank_name} ${withdrawal.masked_account_number}\na.n. ${withdrawal.account_holder_name}`,
        ],
        ['Berlaku sampai', until],
      ]),
      smallPrint(
        'Jangan bagikan kode ini kepada siapa pun, termasuk yang mengaku dari Pintar Pintar. Jika kamu tidak sedang menarik saldo, abaikan email ini dan segera ganti kata sandi akun kamu.',
      ),
    ],
  };
};
