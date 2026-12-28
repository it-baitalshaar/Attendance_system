const DEFAULT_WHATSAPP = '+971527249586';

/**
 * Normalizes a phone number into international digits for wa.me.
 * Handles UAE local formats: 05x..., 5xxxxxxxx, +971..., 00971..., and spaced/dashed input.
 */
export function normalizeWhatsAppDigits(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('971')) return digits;
  if (digits.startsWith('0')) return `971${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('5')) return `971${digits}`;
  return digits;
}

export function isValidWhatsAppNumber(phone: string): boolean {
  const digits = normalizeWhatsAppDigits(phone);
  return digits.length >= 8 && digits.length <= 15;
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const digits = normalizeWhatsAppDigits(phone || DEFAULT_WHATSAPP);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export { DEFAULT_WHATSAPP };
