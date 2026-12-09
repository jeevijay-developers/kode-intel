import kodiAsset from "@/assets/kodi-robot.png.asset.json";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bot, BookOpen, Blocks, ClipboardCheck, Trophy, PlayCircle, MessageCircle, X, ArrowRight, ArrowLeft } from "lucide-react";

const SEEN_KEY = "kodeintel-guide-seen";

const steps = [
  { icon: Bot, title: "Hi, I'm Kodi!", text: "I'll show you around KodeIntel in a few quick steps.", to: null },
  { icon: PlayCircle, title: "Free Demo", text: "Try the full student dashboard as a guest — no sign-up needed.", to: "/guest" },
  { icon: BookOpen, title: "Digital Books", text: "Each chapter has an illustrated book to read at your own pace.", to: "/guest/courses" },
  { icon: Blocks, title: "Code Lab", text: "Snap coding blocks together and watch your program run.", to: "/codelab" },
  { icon: ClipboardCheck, title: "Quizzes & Worksheets", text: "Check what you learned with instant feedback.", to: "/guest/quiz" },
  { icon: Trophy, title: "Achievements", text: "Earn badges and climb the leaderboard as you learn.", to: "/guest/achievements" },
  { icon: MessageCircle, title: "Ask KodeIntel", text: "Stuck? Tap the chat button anytime to ask a question.", to: null },
];

export default function GuideRobot() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);

  useEffect(() => {
    if (pathname === "/" && !localStorage.getItem(SEEN_KEY)) {
      const t = setTimeout(() => setOpen(true), 1200);
      return () => clearTimeout(t);
    }
  }, [pathname]);

  if (pathname.startsWith("/admin")) return null;

  const close = () => { localStorage.setItem(SEEN_KEY, "1"); setOpen(false); setI(0); };
  const step = steps[i];
  const Icon = step.icon;
  const last = i === steps.length - 1;

  return (
    <div className="fixed bottom-5 left-5 z-50 flex flex-col items-start gap-3">
      {open && (
        <div role="dialog" aria-label="Feature guide" className="w-[min(20rem,calc(100vw-2.5rem))] rounded-3xl border border-white/30 bg-background/85 p-5 shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-bottom-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Icon className="h-5 w-5" /></span>
              <h3 className="font-bold text-foreground">{step.title}</h3>
            </div>
            <button onClick={close} aria-label="Close guide" className="rounded-full p-1 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
          </div>
          <p className="text-sm text-muted-foreground">{step.text}</p>
          {step.to && (
            <button onClick={() => { navigate(step.to!); }} className="mt-3 flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
              <ArrowRight className="h-4 w-4" /> Open {step.title}
            </button>
          )}
          <div className="mt-4 flex items-center justify-between">
            <div className="flex gap-1">
              {steps.map((_, n) => <span key={n} className={n === i ? "h-1.5 w-4 rounded-full bg-primary" : "h-1.5 w-1.5 rounded-full bg-muted-foreground/30"} />)}
            </div>
            <div className="flex gap-2">
              {i > 0 && <button onClick={() => setI(i - 1)} aria-label="Previous" className="rounded-full border p-1.5 hover:bg-muted"><ArrowLeft className="h-4 w-4" /></button>}
              <button onClick={() => (last ? close() : setI(i + 1))} className="flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground">
                {last ? "Got it" : "Next"} {!last && <ArrowRight className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      )}
      <button onClick={() => (open ? close() : setOpen(true))} aria-label="Feature guide robot" className="h-20 w-20 drop-shadow-xl transition-transform hover:scale-110 animate-bounce [animation-duration:2.5s]">
        <img src={kodiAsset.url} alt="Kodi the robot" className="h-full w-full object-contain" />
      </button>
    </div>
  );
}
