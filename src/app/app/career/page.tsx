"use client";

import { useState } from "react";
import Link from "next/link";

type GameId = "ttt" | "connect" | "rps" | "word" | "checkers";
const games: { id: GameId; title: string; icon: string; description: string; players: string }[] = [
  { id: "ttt", title: "Tic-Tac-Toe", icon: "⭕", description: "A quick classic. Get three in a row.", players: "2 players" },
  { id: "connect", title: "Connect Four", icon: "🔴", description: "Drop four in a row before your opponent.", players: "2 players" },
  { id: "rps", title: "Rock Paper Scissors", icon: "✊", description: "Choose your move and reveal together.", players: "2 players" },
  { id: "word", title: "Word Challenge", icon: "🔤", description: "Guess the five-letter word in six tries.", players: "2 players" },
  { id: "checkers", title: "Checkers", icon: "♟️", description: "Capture pieces and reach the far side.", players: "2 players" },
];

function winner(board: string[]) {
  for (const [a,b,c] of [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]) if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  return board.every(Boolean) ? "draw" : "";
}

export default function GamesPage() {
  const [game, setGame] = useState<GameId | null>(null);
  const [board, setBoard] = useState<string[]>(Array(9).fill(""));
  const [turn, setTurn] = useState("X");
  const [message, setMessage] = useState("");
  const [rps, setRps] = useState<string[]>([]);
  const [word, setWord] = useState("");
  const [guess, setGuess] = useState("");
  const [guesses, setGuesses] = useState<string[]>([]);
  const [checkers, setCheckers] = useState<number[]>(() => Array.from({length:64},(_,i) => (Math.floor(i/8)<3 && (Math.floor(i/8)+i)%2===1 ? 1 : Math.floor(i/8)>4 && (Math.floor(i/8)+i)%2===1 ? 2 : 0)));

  function start(id: GameId) { setGame(id); setBoard(Array(9).fill("")); setTurn("X"); setMessage(""); setRps([]); setWord(["VYBE","GAMES","FRIEND","PLAY"][Math.floor(Math.random()*4)]); setGuess(""); setGuesses([]); setCheckers(Array.from({length:64},(_,i) => (Math.floor(i/8)<3 && (Math.floor(i/8)+i)%2===1 ? 1 : Math.floor(i/8)>4 && (Math.floor(i/8)+i)%2===1 ? 2 : 0))); }
  function playCell(i: number) { if (board[i] || winner(board)) return; const next = [...board]; next[i] = turn; setBoard(next); setTurn(turn === "X" ? "O" : "X"); }
  function playCheckers(i: number) { if (checkers[i]) return; const from = checkers.findIndex((v, n) => v === (turn === "X" ? 1 : 2) && Math.abs(Math.floor(n/8)-Math.floor(i/8)) === 1 && Math.abs(n%8-i%8) === 1); if (from < 0) return; const next = [...checkers]; next[i] = next[from]; next[from] = 0; setCheckers(next); setTurn(turn === "X" ? "O" : "X"); }
  const result = winner(board);
  return <main className="min-h-screen bg-[#f7f7fb] px-4 py-8 text-gray-900 sm:px-8"><div className="mx-auto max-w-6xl">
    <Link href="/app/explore" className="text-sm font-semibold text-gray-500">← Explore</Link>
    <header className="mt-5 rounded-3xl bg-gradient-to-br from-[#17152e] to-[#39317b] p-7 text-white sm:p-10"><p className="text-sm font-bold uppercase tracking-[.2em] text-violet-200">VYBE ARCADE</p><h1 className="mt-2 text-4xl font-black sm:text-5xl">Games, together.</h1><p className="mt-3 max-w-xl text-violet-100">Pick a game, challenge a friend, and make your next conversation competitive.</p><div className="mt-6 flex flex-wrap gap-3"><a href="/app/connect" className="rounded-full bg-white px-5 py-3 text-sm font-bold text-violet-950">Find friends to play</a><a href="/app/messages" className="rounded-full border border-white/30 px-5 py-3 text-sm font-bold">Open messages</a></div></header>
    {game ? <section className="mt-7 rounded-3xl border border-gray-100 bg-white p-5 shadow-sm sm:p-8"><div className="flex items-center justify-between"><div><button onClick={() => setGame(null)} className="text-sm font-bold text-violet-700">← All games</button><h2 className="mt-2 text-2xl font-black">{games.find(x=>x.id===game)?.title}</h2></div><button onClick={() => start(game)} className="rounded-full border px-4 py-2 text-sm font-bold">Rematch</button></div>
      <p className="mt-3 text-sm text-gray-500">Pass-and-play preview · Player {turn === "X" ? "1" : "2"}</p>
      {game === "ttt" && <div className="mx-auto mt-5 grid max-w-xs grid-cols-3 gap-2">{board.map((v,i)=><button key={i} onClick={()=>playCell(i)} className="aspect-square rounded-2xl bg-violet-50 text-4xl font-black text-violet-800">{v}</button>)}</div>}
      {game === "connect" && <div className="mx-auto mt-5 grid max-w-md grid-cols-7 gap-1 rounded-2xl bg-blue-800 p-3">{Array.from({length:42},(_,i)=><button key={i} onClick={()=>{const col=i%7;const row=[5,4,3,2,1,0].find(r=>!board[r*7+col]);if(row===undefined)return;const n=[...board];n[row*7+col]=turn;setBoard(n);setTurn(turn==="X"?"O":"X");}} className={`aspect-square rounded-full ${board[i]==="X"?"bg-rose-500":board[i]==="O"?"bg-yellow-300":"bg-white"}`} />)}</div>}
      {game === "rps" && <div className="mt-8 flex flex-wrap justify-center gap-3">{["✊ Rock","✋ Paper","✌️ Scissors"].map(x=><button key={x} onClick={()=>{if(rps.length<2)setRps([...rps,x]);}} className="rounded-2xl border px-6 py-5 font-bold hover:bg-violet-50">{x}</button>)}<p className="w-full text-center text-gray-600">{rps.length===2?`${rps[0]} vs ${rps[1]} — ${rps[0]===rps[1]?"Draw": "Round complete"}`:`Player ${rps.length+1}, choose your move`}</p></div>}
      {game === "word" && <div className="mx-auto mt-8 max-w-sm"><p className="mb-3 text-center text-gray-600">Guess the hidden word in six tries.</p><div className="flex gap-2"><input value={guess} maxLength={5} onChange={e=>setGuess(e.target.value.toUpperCase())} className="min-w-0 flex-1 rounded-xl border px-4 py-3 uppercase" placeholder="5 letters"/><button onClick={()=>{if(guess.length===5){setGuesses([...guesses,guess]);setGuess("");}}} className="rounded-xl bg-violet-700 px-4 font-bold text-white">Guess</button></div><div className="mt-4 space-y-2">{guesses.map((g,i)=><p key={i} className="rounded-lg bg-gray-100 p-3 font-mono tracking-[.3em]">{g} {g===word?"✓":""}</p>)}</div>{guesses.includes(word)&&<p className="mt-3 font-bold text-green-700">Solved!</p>}</div>}
      {game === "checkers" && <div className="mx-auto mt-6 grid max-w-sm grid-cols-8 overflow-hidden rounded-xl">{checkers.map((v,i)=><button key={i} onClick={()=>playCheckers(i)} className={`aspect-square flex items-center justify-center ${(Math.floor(i/8)+i)%2?"bg-violet-800":"bg-violet-100"}`}>{v>0&&<span className={`h-3/4 w-3/4 rounded-full shadow ${v===1?"bg-gray-900":"bg-white"}`}/>}</button>)}</div>}
      {(result||message)&&<p className="mt-5 text-center text-lg font-black">{result==="draw"?"It’s a draw!":result?`Player ${result} wins!`:message}</p>}
      <p className="mt-6 text-center text-xs text-amber-700">This local preview is for gameplay interaction. Online challenges are enabled after the database migration is applied.</p>
    </section> : <><div className="mt-8 flex items-end justify-between"><div><h2 className="text-2xl font-black">Choose a game</h2><p className="mt-1 text-sm text-gray-500">Quick rounds are better with friends.</p></div><span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800">5 games</span></div><div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{games.map(g=><article key={g.id} className="rounded-3xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-md"><div className="flex h-28 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-100 to-fuchsia-100 text-5xl">{g.icon}</div><div className="mt-4 flex items-center justify-between"><h3 className="font-extrabold">{g.title}</h3><span className="text-xs text-gray-400">{g.players}</span></div><p className="mt-2 min-h-10 text-sm text-gray-500">{g.description}</p><button onClick={()=>start(g.id)} className="mt-4 w-full rounded-xl bg-gray-950 py-3 text-sm font-bold text-white hover:bg-violet-800">Play preview</button></article>)}</div><aside className="mt-7 rounded-3xl border border-dashed border-violet-200 bg-violet-50 p-6"><h3 className="font-extrabold">Play with a friend</h3><p className="mt-1 text-sm text-gray-600">Game invites are for mutual followers. Follow each other to start playing.</p><a href="/app/connect" className="mt-4 inline-flex rounded-full bg-violet-700 px-4 py-2 text-sm font-bold text-white">Find mutuals</a></aside></>}
  </div></main>;
}
