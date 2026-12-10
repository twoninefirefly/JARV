// A QR code drawn as plain SVG, so it needs no canvas and no network.
import qr from 'qrcode-generator';

/** The square pattern for a short piece of text, as one SVG path. */
export function QrCode({ text, size = 220 }: { text: string; size?: number }) {
  const code = qr(0, 'M');
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  const quiet = 2;
  const span = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (code.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  return (
    <svg className="qr" width={size} height={size} viewBox={`0 0 ${span} ${span}`} role="img" aria-label="QR-Code">
      <rect width={span} height={span} fill="#ffffff" rx="1" />
      <path d={d} fill="#0b0b0c" />
    </svg>
  );
}
