import { useEffect, useRef, useState } from "react";
import { LiquidButton } from "./ui/liquid-glass-button"; // ── 1. IMPORT THE LIQUID BUTTON ──
import "./Steps.css";

const STEPS = [
  {
    num: "01",
    tag: "Content View",
    title: "Anonymous Impression",
    desc: "A creator publishes content across YouTube, Instagram, X, or LinkedIn with an organic call-to-action (CTA).",
  },
  {
    num: "02",
    tag: "Engagement",
    title: "Comments & Keywords",
    desc: "The viewer comments a trigger keyword (e.g. 'GROWTH') or replies to the post, expressing high intent.",
  },
  {
    num: "03",
    tag: "Conversation",
    title: "Conversational Auto-DM",
    desc: "Our engine instantly triggers a DM conversation on Instagram/X/LinkedIn, delivering a tracked SmartLink.",
  },
  {
    num: "04",
    tag: "Click",
    title: "SmartLink Identity Resolve",
    desc: "The visitor clicks the link. We resolve fingerprints, cookies, and context, redirecting them in under 50ms.",
  },
  {
    num: "05",
    tag: "Lead",
    title: "Identity Stitching Graph",
    desc: "The visitor submits an email. Our identity graph stitches cookie/fingerprint IDs to a single Canonical Profile.",
  },
  {
    num: "06",
    tag: "Call",
    title: "Booked Call Tracking",
    desc: "The lead books a strategy call (Calendly/Cal). Track 1ON1 maps the booking back to the original source content.",
  },
  {
    num: "07",
    tag: "Sale & Revenue",
    title: "Attribution Complete ($$$)",
    desc: "Stripe alerts a sale. Our multi-touch engine splits the revenue mathematically across all contributing content.",
  },
];


export default function Steps() {
  const sectionRef = useRef<HTMLElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [progress, setProgress] = useState<number[]>(STEPS.map(() => 0));
  const [lineProgress, setLineProgress] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const section = sectionRef.current;
      const container = containerRef.current;
      if (!section || !container) return;

      const sectionTop = section.getBoundingClientRect().top;
      const sectionH   = section.offsetHeight;
      const winH       = window.innerHeight;

      const raw = (winH * 0.65 - sectionTop) / (sectionH - winH * 0.35);
      const total = Math.min(1, Math.max(0, raw));
      setLineProgress(total);

      const slice = 1 / STEPS.length;
      const newProgress = STEPS.map((_, i) => {
        const start = i * slice;
        const p = (total - start) / slice;
        return Math.min(1, Math.max(0, p));
      });
      setProgress(newProgress);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <section className="steps glass-bg" id="how-it-works" ref={sectionRef}>

      {/* Section header */}
      <div className="steps__head">
        <span className="steps__section-label">Attribution Pipeline</span>
        <h2 className="steps__section-title">How Track 1ON1 Attributes Sales</h2>
      </div>

      <div className="steps__container" ref={containerRef}>

        {/* Single vertical track line */}
        <div className="steps__track">
          <div
            className="steps__track-fill"
            style={{ transform: `scaleY(${lineProgress})` }}
          />
        </div>

        {STEPS.map((step, i) => {
          const p = progress[i];
          const opacity = Math.min(1, p / 0.4);
          const translateY = (1 - opacity) * 24; 

          return (
            <div key={step.num} className="steps__item">
              {/* Left — number dot on the track */}
              <div className="steps__left">
                <div
                  className="steps__dot-wrap"
                  style={{ opacity: Math.min(1, p / 0.2) }}
                >
                  <div className={`steps__dot ${p > 0.02 ? "steps__dot--active" : ""}`} />
                  <span className="steps__num">{step.num}</span>
                </div>
              </div>

              {/* Right — content */}
              <div
                className="steps__content"
                style={{
                  opacity,
                  transform: `translateY(${translateY}px)`,
                }}
              >
                <span className="steps__tag">{step.tag}</span>
                <h3 className="steps__title">{step.title}</h3>
                <p className="steps__desc">{step.desc}</p>
                
                {/* ── 2. REPLACED WITH LIQUID BUTTON ── */}
                <LiquidButton
                  size="md"
                  variant="purple"
                  className="w-fit min-w-[140px] h-10 px-6 flex items-center justify-center text-sm font-medium tracking-tight"
                  onClick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' })}
                >
                  Get Started <span style={{ display: 'inline-block', transform: 'rotate(-45deg)', fontSize: '13px', marginLeft: '4px' }}>↗</span>
                </LiquidButton>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}