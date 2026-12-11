export interface ParsedChineseIdCard {
  normalized: string;
  birthDate: string; // YYYY-MM-DD, empty if not recognized
  birthYearMonth: string; // YYYY年MM月, empty if not recognized
  gender?: '男' | '女';
  age?: number;
  status: 'empty' | 'incomplete' | 'valid' | 'invalid_date' | 'invalid_format';
}

const isValidCalendarDate = (year: number, month: number, day: number): boolean => {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
};

const computeAge = (year: number, month: number, day: number): number => {
  const today = new Date();
  let age = today.getFullYear() - year;
  const m = today.getMonth() + 1 - month;
  if (m < 0 || (m === 0 && today.getDate() < day)) {
    age--;
  }
  return age >= 0 ? age : 0;
};

export const normalizeChineseIdCard = (raw?: string): string => {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '').toUpperCase().slice(0, 18);
};

export const parseChineseIdCard = (raw?: string): ParsedChineseIdCard => {
  const normalized = normalizeChineseIdCard(raw);
  if (!normalized) {
    return { normalized: '', birthDate: '', birthYearMonth: '', status: 'empty' };
  }

  // 18-digit resident ID card
  if (/^\d{17}[\dX]$/.test(normalized)) {
    const year = parseInt(normalized.slice(6, 10), 10);
    const month = parseInt(normalized.slice(10, 12), 10);
    const day = parseInt(normalized.slice(12, 14), 10);
    if (!isValidCalendarDate(year, month, day)) {
      return { normalized, birthDate: '', birthYearMonth: '', status: 'invalid_date' };
    }
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    const genderDigit = parseInt(normalized.charAt(16), 10);
    return {
      normalized,
      birthDate: `${year}-${mm}-${dd}`,
      birthYearMonth: `${year}年${mm}月`,
      gender: genderDigit % 2 === 1 ? '男' : '女',
      age: computeAge(year, month, day),
      status: 'valid',
    };
  }

  // 15-digit legacy resident ID card
  if (/^\d{15}$/.test(normalized)) {
    const year = 1900 + parseInt(normalized.slice(6, 8), 10);
    const month = parseInt(normalized.slice(8, 10), 10);
    const day = parseInt(normalized.slice(10, 12), 10);
    if (!isValidCalendarDate(year, month, day)) {
      return { normalized, birthDate: '', birthYearMonth: '', status: 'invalid_date' };
    }
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    const genderDigit = parseInt(normalized.charAt(14), 10);
    return {
      normalized,
      birthDate: `${year}-${mm}-${dd}`,
      birthYearMonth: `${year}年${mm}月`,
      gender: genderDigit % 2 === 1 ? '男' : '女',
      age: computeAge(year, month, day),
      status: 'valid',
    };
  }

  if (normalized.length < 18 && /^\d{1,17}$/.test(normalized)) {
    return { normalized, birthDate: '', birthYearMonth: '', status: 'incomplete' };
  }

  return { normalized, birthDate: '', birthYearMonth: '', status: 'invalid_format' };
};

export const formatBirthYearMonth = (birthDate?: string): string => {
  if (!birthDate) return '';
  const match = /^(\d{4})-(\d{2})/.exec(birthDate.trim());
  if (!match) return '';
  return `${match[1]}年${match[2]}月`;
};
