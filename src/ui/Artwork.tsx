import { useId } from 'react'

export function Mark() {
  return <svg width="37" height="37" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <rect width="40" height="40" rx="11" fill="#08765E"/>
    <path d="M11 28 20 12 29 28H11Z" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinejoin="round"/>
    <circle cx="11" cy="28" r="3.8" fill="#C5F586" stroke="#08765E" strokeWidth="1.5"/>
    <circle cx="29" cy="28" r="3.8" fill="white" stroke="#08765E" strokeWidth="1.5"/>
    <circle cx="20" cy="12" r="3.8" fill="white" stroke="#08765E" strokeWidth="1.5"/>
  </svg>
}

export function CargoArt({ paint }: { paint: boolean }) {
  const id = useId()
  const fill = (key: string) => 'url(#' + id + key + ')'
  return <svg className="cargo-art" viewBox="0 0 104 86" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id={id+'metal'}>
        <stop stopColor="#8296A1"/><stop offset=".18" stopColor="#DAE5EA"/>
        <stop offset=".42" stopColor="#fff"/><stop offset=".79" stopColor="#B3C4CE"/><stop offset="1" stopColor="#6D818F"/>
      </linearGradient>
      <linearGradient id={id+'paint'}>
        <stop stopColor="#D75819"/><stop offset=".32" stopColor="#FFAA42"/>
        <stop offset=".61" stopColor="#FF9130"/><stop offset="1" stopColor="#D85A18"/>
      </linearGradient>
      <linearGradient id={id+'blue'} x2=".95" y2=".6">
        <stop stopColor="#A0D5F9"/><stop offset=".35" stopColor="#73B5EB"/><stop offset=".94" stopColor="#3379C1"/>
      </linearGradient>
    </defs>
    <ellipse cx="52" cy="75" rx="33" ry="5" fill="#183743" opacity=".1"/>
    {paint ? <g>
      <path d="M25 21H79L76 68Q75 75 51 75T28 68Z" fill={fill('metal')} stroke="#768C95" strokeWidth="1"/>
      <path d="M26 27Q52 36 78 27L76.5 63Q52 73 27.5 63Z" fill={fill('paint')}/>
      <path d="M29 63Q52 71 75 63" stroke="#9E3C13" opacity=".6"/>
      <path d="M29 69Q51 78 75 69" stroke="white" opacity=".7"/>
      <path d="M24 19H80V23C80 33 24 33 24 23Z" fill={fill('metal')} stroke="#758996"/>
      <ellipse cx="52" cy="19" rx="28" ry="8" fill="#DCE5EB" stroke="#8296A0"/>
      <ellipse cx="52" cy="19" rx="24" ry="5.6" fill="#A14018"/>
      <ellipse cx="52" cy="20" rx="23" ry="4.6" fill="#FF9938"/>
      <path d="M36 21Q43 17 58 18" stroke="#FFD57C" strokeWidth="1.6" strokeLinecap="round"/>
      <path d="M38 23Q44 24 48 24V37Q46 42 44 38V32Q44 29 41 29Q38 29 38 26Z" fill="#F9922D"/>
      <path d="M26 35C6 27 25 57 53 57Q77 57 79 35" stroke="#485F6B" strokeWidth="2.1" strokeLinecap="round"/>
      <path d="M37 54Q46 58 55 57" stroke="#273A44" strokeLinecap="round" strokeWidth="4.8"/>
      <circle cx="78" cy="35" r="3.5" fill="#6C7981"/><circle cx="78" cy="35" r="2" fill="#C0CED6"/>
      <path d="M60 32C59 37 53 42 53 45A7 7 0 0 0 67 45C67 42 61 36 60 32Z" fill="#FFF6DF"/>
    </g> : <g>
      <path d="M27 27V19H46V27L51 25 56 13Q57 10 60 10H70Q75 10 76 16L78 25Q83 29 83 36V68Q83 74 75 75H35Q27 74 27 69Z M57 25H72L70 17H61Z"
        fill="#2365A6" fillRule="evenodd"/>
      <path d="M24 26L30 21H42L48 25L52 13Q53 10 57 10H68Q72 10 73 16L74 26Q77 28 77 34V68Q77 74 71 74H31Q23 74 23 67V34Q23 29 24 26Z M54 25H69L67 16H57Z"
        fill={fill('blue')} fillRule="evenodd" stroke="#347DB3" strokeWidth="1.1"/>
      <path d="M26 32Q27 28 31 28H68" stroke="#B6E0FC" strokeWidth="2" strokeLinecap="round"/>
      <path d="M30 35H70V63H30Z" fill="#F5FBFF"/>
      <path d="M30 35H70V41H30Z" fill="#1C5084"/>
      <path d="M30 60Q48 60 54 52L70 55V64H30Z" fill="#62BBD8"/>
      <path d="M48 43C45 47 42 50 42 53A6 6 0 1 0 54 53C54 50 51 47 48 43" fill="#3880C1"/>
      <rect x="26" y="12" width="18" height="10" rx="2.5" fill="#1B416C"/>
      <path d="M29 14V19M33 14V19M37 14V19M41 14V19" stroke="#4676A7" strokeWidth="1.7"/>
      <path d="M30 69H68" stroke="#225989" strokeWidth="1.6" opacity=".6" strokeLinecap="round"/>
    </g>}
  </svg>
}
