export function Mark({ size = 31 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden>
      <path d="M20 1 40 11 20 21 0 11Z" fill="#4266ff" />
      <path d="m0 20 6-3 14 7 14-7 6 3-20 10Z" fill="#294ee5" />
      <path d="m0 29 6-3 14 7 14-7 6 3-20 10Z" fill="#1836b5" />
    </svg>
  );
}
export function Waves() {
  return (
    <svg className="waves" aria-hidden viewBox="0 0 1500 520" preserveAspectRatio="none">
      <defs>
        <linearGradient id="wavepaint">
          <stop stopColor="#537aff" stopOpacity=".46" />
          <stop offset=".36" stopColor="#96b6ff" stopOpacity=".16" />
          <stop offset=".6" stopColor="#b899ff" stopOpacity=".09" />
          <stop offset="1" stopColor="#8a6afa" stopOpacity=".53" />
        </linearGradient>
      </defs>
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          stroke="url(#wavepaint)"
          strokeWidth=".85"
          fill="none"
          d={`M -40 ${138 + i * 6} C 155 ${280 + i * 10} 238 ${540 - i * 9} 490 ${350 + i * 2} S 840 260 1050 ${332 + i * 3} S 1370 ${95 + i * 11} 1540 ${148 + i * 5}`}
        />
      ))}
    </svg>
  );
}
export function Picture({ kind }: { kind: number }) {
  return (
    <svg aria-hidden viewBox="0 0 280 126" className={"picture pic" + kind}>
      {kind === 0 && (
        <>
          <defs>
            <linearGradient id="lineplot" x2="0" y2="1">
              <stop stopColor="#6989fe" stopOpacity=".45" />
              <stop offset="1" stopColor="#6889ff" stopOpacity=".01" />
            </linearGradient>
          </defs>
          <g transform="translate(39 19)">
            <rect x="4" y="7" width="202" height="119" rx="9" fill="#d7dfff" opacity=".65" />
            <rect width="202" height="119" rx="9" fill="white" stroke="#c6d6ff" />
            <g fill="#a6bdf4">
              {[13, 20, 27].map((x) => (
                <circle key={x} cx={x} cy="11" r="1.9" />
              ))}
            </g>
            <path
              stroke="#e8edff"
              d="M0 21h202M14 51h175M14 70h175M14 89h175M45 34v66M87 34v66M129 34v66M171 34v66"
            />
            <path fill="#cdd9ff" d="M14 30h36v5H14zM158 30h30v5h-30z" />
            <path
              fill="url(#lineplot)"
              d="M14 86 35 72 52 79 76 59 92 68 112 58 130 69 156 45 172 57 189 45V104H14Z"
            />
            <path
              stroke="#3d62f8"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.6"
              fill="none"
              d="M14 86 35 72 52 79 76 59 92 68 112 58 130 69 156 45 172 57 189 45"
            />
            <circle cx="156" cy="45" r="4" fill="#3d62f8" stroke="white" strokeWidth="1.6" />
            <rect x="134" y="17" width="44" height="19" rx="5" fill="#335bf3" />
            <text x="156" y="30" fill="white" fontSize="10" fontWeight="600" textAnchor="middle">
              50.0%
            </text>
          </g>
        </>
      )}
      {kind === 1 && (
        <g transform="translate(38 20)">
          <rect x="6" y="6" width="202" height="127" rx="10" fill="#f7cba8" />
          <rect width="202" height="126" rx="10" fill="#fffdf8" stroke="#f3c6a6" />
          <text x="13" y="24" fontSize="16" fontWeight="700" fill="#7f4329" fontFamily="Georgia">
            Corner <tspan fontStyle="italic">coffee</tspan>
          </text>
          <path stroke="#e5c9b1" d="M13 34h176M13 74h176" />
          {[0, 1].map((i) => (
            <g key={i} transform={`translate(13 ${41 + 41 * i})`}>
              <rect width="26" height="26" rx="6" fill={i ? "#ffedca" : "#f8ddc6"} />
              {i ? (
                <path d="M2 17Q13 -3 24 17L21 20Q13 14 5 20Z" fill="#e69c42" />
              ) : (
                <>
                  <path d="M7 6h13l-2 16H9Z" fill="#995336" />
                  <path stroke="#765649" strokeWidth="1.6" d="m14 10 3-8" />
                  <path stroke="#fbd09f" d="m9 9 5 4 3-4" />
                </>
              )}
              <rect x="34" y="5" width={i ? 46 : 58} height="5" rx="2" fill="#af8264" />
              <rect x="34" y="15" width="23" height="4" rx="2" fill="#e5c2a5" />
              <circle cx="132" cy="13" r="8" fill="none" stroke="#e7cbb6" />
              <path stroke="#844428" d="M129 13h6" />
              <text x="148" y="17" fontSize="11" fill="#67412c">
                1
              </text>
              <circle cx="168" cy="13" r="8" fill="#a4532d" />
              <path stroke="white" d="M164 13h8m-4-4v8" />
            </g>
          ))}
        </g>
      )}
      {kind === 2 && (
        <g transform="translate(39 19)">
          <rect x="5" y="7" width="202" height="126" rx="10" fill="#bce6d7" />
          <rect width="202" height="120" rx="10" fill="#fafffc" stroke="#bce5d6" />
          <rect x="11" y="12" width="180" height="56" rx="7" fill="#167c69" />
          <path d="M119 68Q154 47 191 40v22q0 6-7 6Z" fill="#229881" />
          <path d="M143 68Q157 61 191 54v8q0 6-7 6Z" fill="#40b59c" />
          <text x="23" y="31" fill="#b8f7db" fontSize="9" fontWeight="bold">
            每人应付
          </text>
          <text x="22" y="55" fill="white" fontSize="19" fontWeight="600">
            ¥ 86.00
          </text>
          <rect x="12" y="82" width="40" height="5" rx="2" fill="#9acabd" />
          <rect x="12" y="93" width="24" height="4" rx="2" fill="#d5eae1" />
          {["−", "4", "+"].map((s, i) => (
            <g key={i} transform={`translate(${125 + i * 24} 79)`}>
              <rect width="18" height="18" rx="5" fill={i === 1 ? "none" : "#d8f3e9"} />
              <text x="9" y="13" fill="#0f795a" fontSize="12" textAnchor="middle">
                {s}
              </text>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
