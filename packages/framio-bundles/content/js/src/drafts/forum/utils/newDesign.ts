/** custom-homepage'in yeni tasarımı açık ve ekran telefon değil: görünümü orada (less/compose.less), satırların düzeni burada */
export const isNewDesign = (): boolean => document.documentElement.classList.contains('St-New');

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/** "10.42", "dün 22.15", "yarın 20.00", "3 Tem 14.05", "4 Ara '25 14.05" */
export function shortWhen(date: Date): string {
  const now = new Date();
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(date) - day(now)) / 86400000);
  const time = String(date.getHours()).padStart(2, '0') + '.' + String(date.getMinutes()).padStart(2, '0');
  if (days === 0) return time;
  if (days === -1) return 'dün ' + time;
  if (days === 1) return 'yarın ' + time;
  const year = date.getFullYear() === now.getFullYear() ? '' : ' ' + date.getFullYear();
  return date.getDate() + ' ' + MONTHS[date.getMonth()] + year + ' ' + time;
}
