/** Christmas cap worn by the logo. Position and size it on a `relative` parent. */
export default function SantaCap({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className={`pointer-events-none absolute -rotate-12 drop-shadow-sm ${className}`}
    >
      {/* hat */}
      <path d="M11 47 C13 26 25 11 40 12 C51 13 57 23 58 36 L47 29 C47 35 49 42 51 47 Z" fill="#DC2626" />
      {/* fold shadow */}
      <path d="M47 29 L58 36 C56 26 51 19 44 17 C47 20 48 24 47 29 Z" fill="#B91C1C" />
      {/* fur brim */}
      <rect x="6" y="44" width="50" height="12" rx="6" fill="#FFF" stroke="#D4D4D8" strokeWidth="1.5" />
      {/* pom-pom */}
      <circle cx="57" cy="39" r="6.5" fill="#FFF" stroke="#D4D4D8" strokeWidth="1.5" />
    </svg>
  );
}
