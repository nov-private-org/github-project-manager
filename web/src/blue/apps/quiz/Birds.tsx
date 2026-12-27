export function Birds(){
 return <svg viewBox="0 0 380 178" width="100%" aria-hidden="true">
 <defs>
 <g id="quiz-spark"><path d="M0 -11 Q1 0 8 0 Q0 1 0 11 Q-1 0 -8 0 Q0 -1 0 -11" fill="#e89935"/></g>
 <g id="quiz-leaf" fill="#659281"><path d="M0 0Q-18 -26 -33 -20Q-29 -2 0 0M-4 -2Q-33 -1 -36 12Q-18 16 -4 -2M-1 -2Q-2 -27 8 -34Q19 -17 -1 -2"/></g>
 </defs>
 <path fill="#ef525c" d="M190 43C182 35 163 26 172 15Q180 7 190 20Q202 4 210 16C218 27 199 38 190 43"/>
 <use href="#quiz-spark" x="78" y="52"/><use href="#quiz-spark" x="292" y="32"/><use href="#quiz-spark" x="334" y="86"/>
 <path d="M44 141Q180 161 334 141" stroke="#674034" strokeWidth="5" fill="none" strokeLinecap="round"/>
 <use href="#quiz-leaf" transform="translate(56 143) rotate(15)"/><use href="#quiz-leaf" transform="translate(321 142) scale(-1 1) rotate(22)"/>
 {[false,true].map((flip,i)=><g key={i} transform={flip?'translate(380 0) scale(-1 1)':''}>
 <path d="M127 132l-2 16m16 -16 1 17" strokeWidth="4" stroke="#573938"/>
 <path d="M93 104L57 116Q47 124 62 128L93 126L73 135Q71 143 112 134C153 149 185 126 179 85C175 39 120 34 105 74Z" fill={flip?'#ffbc45':'#ff8882'}/>
 <path d="M175 78l14 6-12 6" fill="#b65b24"/>
 <path d="M103 92Q125 76 141 101Q140 129 84 117Q69 113 103 92" fill={flip?'#ec8831':'#eb515a'}/>
 <path d="M103 102l-6 5m17-4-6 6m16-6-5 5" stroke="#fff2c2" strokeWidth="3" strokeLinecap="round"/>
 <circle cx="158" cy="75" r="4.5" fill="#39292d"/><ellipse cx="152" cy="88" rx="8" ry="5" fill={flip?'#ff8660':'#ffb7b1'}/>
 <path d="M126 55Q109 37 119 35Q126 35 132 51Q129 30 139 34Q144 35 138 51" fill={flip?'#ffbc45':'#ff8882'}/>
 </g>)}
 </svg>
}
