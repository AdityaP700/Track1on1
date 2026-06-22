import React, { useEffect, useState } from "react";
import {
  useMotionValue,
  useMotionValueEvent,
  type MotionValue,
} from "framer-motion";
import "./FeatureAnimations.css";

// ──────────────────────────────────────────────────────────────────────────
// Scroll-scrub helpers
// ──────────────────────────────────────────────────────────────────────────
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const remap = (v: number, inA: number, inB: number) =>
  clamp((v - inA) / (inB - inA), 0, 1);

// Subscribe to an optional scroll-progress MotionValue. When `progress` is
// provided the component is "scrubbed" by scroll; otherwise it falls back to
// its own autoplay timers (so each animation still works standalone).
function useScrub(progress?: MotionValue<number>) {
  const fallback = useMotionValue(0);
  const mv = progress ?? fallback;
  const [p, setP] = useState<number>(() => mv.get());
  useMotionValueEvent(mv, "change", (v) => setP(v));
  return { p, scrubbed: !!progress };
}

type AnimProps = { progress?: MotionValue<number> };

// ──────────────────────────────────────────────────────────────────────────
// SVG Brand Icons (High-Fidelity Vectors)
// ──────────────────────────────────────────────────────────────────────────
const YouTubeLogo = () => (
  <svg viewBox="0 0 24 24" fill="#FF0000">
    <path d="M23.498 6.163a3.003 3.003 0 0 0-2.11-2.107C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.388.511a3.002 3.002 0 0 0-2.11 2.107C0 8.053 0 12 0 12s0 3.947.502 5.837a3.003 3.003 0 0 0 2.11 2.107c1.883.511 9.388.511 9.388.511s7.505 0 9.388-.511a3.002 3.002 0 0 0 2.11-2.107c.502-1.89.502-5.837.502-5.837s0-3.947-.502-5.837zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

const InstagramLogo = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: "#E1306C" }}>
    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
  </svg>
);

const XTwitterLogo = () => (
  <svg viewBox="0 0 24 24" fill="#000000">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const AttributionBolt = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

const SeekPlayIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 5v14l11-7z" />
  </svg>
);

// ──────────────────────────────────────────────────────────────────────────
// 1. ATTRIBUTION FLOW ANIMATION
// ──────────────────────────────────────────────────────────────────────────
export function AttributionAnimation({ progress }: AnimProps) {
  const { p, scrubbed } = useScrub(progress);
  const [autoPhase, setAutoPhase] = useState(0);

  useEffect(() => {
    if (scrubbed) return; // scroll drives it instead
    const timer = setInterval(() => {
      setAutoPhase((prev) => (prev + 1) % 3);
    }, 3000);
    return () => clearInterval(timer);
  }, [scrubbed]);

  // Which source lights up, and when the conversion card reveals.
  const activeSource = scrubbed
    ? clamp(Math.floor(remap(p, 0.15, 0.72) * 3), 0, 2)
    : autoPhase;
  const showConversion = scrubbed ? p > 0.55 : true;

  const sources = [
    { logo: <YouTubeLogo />, name: "YouTube", sub: "YT-0412 VSL" },
    { logo: <InstagramLogo />, name: "Instagram", sub: "IG-Bio-Link" },
    { logo: <XTwitterLogo />, name: "X / Twitter", sub: "X-Thread-05" },
  ];

  return (
    <div className="animation-container">
      <div className="premium-window">
        <div className="premium-window__header">
          <div className="window-dots">
            <span className="window-dot red"></span>
            <span className="window-dot yellow"></span>
            <span className="window-dot green"></span>
          </div>
          <span className="window-title">Attribution Stream</span>
        </div>
        <div className="premium-window__body">
          {/* SVG Connector Paths */}
          <svg className="attr-svg-overlay" viewBox="0 0 320 160">
            {/* Background routes */}
            <path d="M 68 35 C 110 35, 110 80, 150 80" className="attr-path-bg" />
            <path d="M 68 80 C 110 80, 110 80, 150 80" className="attr-path-bg" />
            <path d="M 68 125 C 110 125, 110 80, 150 80" className="attr-path-bg" />
            <path d="M 210 80 H 260" className="attr-path-bg" />

            {/* Glowing active overlays */}
            <path d="M 68 35 C 110 35, 110 80, 150 80" className={`attr-path-dash dash-yt ${activeSource === 0 ? "is-active" : ""}`} />
            <path d="M 68 80 C 110 80, 110 80, 150 80" className={`attr-path-dash dash-ig ${activeSource === 1 ? "is-active" : ""}`} />
            <path d="M 68 125 C 110 125, 110 80, 150 80" className={`attr-path-dash dash-tw ${activeSource === 2 ? "is-active" : ""}`} />
            <path d="M 210 80 H 260" className="attr-path-out" />
          </svg>

          <div className="attr-flow-grid">
            {/* Left: Brand nodes with simulated metrics */}
            <div className="source-nodes-col">
              {sources.map((s, i) => (
                <div key={s.name} className={`high-fi-node ${activeSource === i ? "active" : ""}`}>
                  {s.logo}
                  <div className="node-meta">
                    <span className="node-name">{s.name}</span>
                    <span className="node-subtext">{s.sub}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Center: Attribution Engine Core */}
            <div className="attr-hub-col">
              <div className="attributor-core">
                <div className="core-pulse-rings"></div>
                <AttributionBolt />
              </div>
            </div>

            {/* Right: Live Conversion Event Card */}
            <div className="conversion-col">
              <div
                className="conversion-event-card"
                style={
                  scrubbed
                    ? {
                        opacity: showConversion ? 1 : 0,
                        transform: showConversion
                          ? "translateY(0) scale(1)"
                          : "translateY(10px) scale(0.95)",
                        transition:
                          "opacity 0.4s ease, transform 0.5s cubic-bezier(0.16,1,0.3,1)",
                        animation: "none",
                      }
                    : undefined
                }
              >
                <div className="customer-row">
                  <div className="customer-avatar">MC</div>
                  <div className="customer-details">
                    <span className="customer-name">Marcus Chen</span>
                    <span className="customer-email">marcus@chenmedia.co</span>
                  </div>
                </div>
                <div className="event-details-row">
                  <span className="event-label">Creator Pro Bundle</span>
                  <span className="event-amount">+$197.00</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// 2. COMPETITOR RESEARCH / SPY ANIMATION
// ──────────────────────────────────────────────────────────────────────────
export function SpyAnimation({ progress }: AnimProps) {
  const { p, scrubbed } = useScrub(progress);
  const fullHandle = "@aliabdaal";

  // Autoplay state (used only when not scrubbed).
  const [autoText, setAutoText] = useState("");
  const [autoStatus, setAutoStatus] = useState("typing");

  useEffect(() => {
    if (scrubbed) return;
    let index = 0;
    let timer: any;

    const runCycle = () => {
      setAutoStatus("typing");
      setAutoText("");
      index = 0;

      const type = () => {
        if (index < fullHandle.length) {
          setAutoText((prev) => prev + fullHandle.charAt(index));
          index++;
          timer = setTimeout(type, 150);
        } else {
          timer = setTimeout(() => {
            setAutoStatus("loading");
            timer = setTimeout(() => {
              setAutoStatus("results");
              timer = setTimeout(runCycle, 5000);
            }, 1200);
          }, 800);
        }
      };

      timer = setTimeout(type, 600);
    };

    runCycle();
    return () => clearTimeout(timer);
  }, [scrubbed]);

  // Scrubbed derivation: type out, then load, then reveal results.
  const chars = Math.round(remap(p, 0.12, 0.42) * fullHandle.length);
  const searchText = scrubbed ? fullHandle.slice(0, chars) : autoText;
  const status = scrubbed
    ? chars < fullHandle.length
      ? "typing"
      : p < 0.6
        ? "loading"
        : "results"
    : autoStatus;

  return (
    <div className="animation-container">
      <div className="premium-window">
        <div className="premium-window__header">
          <div className="window-dots">
            <span className="window-dot red"></span>
            <span className="window-dot yellow"></span>
            <span className="window-dot green"></span>
          </div>
          <span className="window-title">Competitor Intelligence</span>
        </div>
        <div className="premium-window__body">
          <div className="spy-layout">
            {/* Input Bar */}
            <div className="spy-search-container">
              <span style={{ color: "var(--purple-500)", display: "flex" }}>
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <span className="spy-search-box">{searchText}</span>
            </div>

            {status === "loading" && (
              <div className="spy-loader">
                <div className="spy-spinner"></div>
              </div>
            )}

            {status === "results" && (
              <>
                {/* Creator Profile Mock */}
                <div className="spy-creator-profile">
                  <div className="spy-creator-avatar">
                    <span style={{ fontSize: "10px", fontWeight: "800" }}>AA</span>
                  </div>
                  <div className="spy-creator-meta">
                    <span className="spy-creator-handle">Ali Abdaal</span>
                    <span className="spy-creator-stats">
                      <span>3.2M Subs</span>
                      <span>•</span>
                      <span>Productivity Niche</span>
                    </span>
                  </div>
                </div>

                {/* Tabs */}
                <div className="spy-tabs-header">
                  <span className="spy-tab-active">Viral Hooks</span>
                  <span>Top CTAs</span>
                  <span>Outlines</span>
                </div>

                {/* Analyzed hooks report */}
                <div className="spy-report-cards">
                  <div className="spy-report-card delay-1">
                    <div className="spy-report-content">
                      <span className="spy-report-tag">Hook Pattern A</span>
                      <span className="spy-report-text">"How I design my days to avoid burnouts..."</span>
                    </div>
                    <span className="spy-score-badge">9.8/10 CR</span>
                  </div>
                  <div className="spy-report-card delay-2">
                    <div className="spy-report-content">
                      <span className="spy-report-tag">Hook Pattern B</span>
                      <span className="spy-report-text">"The single rule that saved me 4 hours..."</span>
                    </div>
                    <span className="spy-score-badge">9.2/10 CR</span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// 3. YOUTUBE CLICK TIMESTAMPS
// ──────────────────────────────────────────────────────────────────────────
export function TimestampsAnimation({ progress }: AnimProps) {
  const { p, scrubbed } = useScrub(progress);
  const [autoPlayhead, setAutoPlayhead] = useState(0);
  const totalBars = 32;

  // Real-world representation of user click intensity waveform
  const clickWave = [
    12, 16, 20, 28, 48, 55, 38, 25, 20, 18, 26, 32, 45, 78, 92, 85,
    50, 30, 22, 16, 24, 38, 42, 60, 48, 30, 22, 15, 20, 28, 42, 30,
  ];

  useEffect(() => {
    if (scrubbed) return;
    let animationFrameId: number;
    const startTime = Date.now();
    const duration = 6000; // 6 seconds loop

    const update = () => {
      const elapsed = (Date.now() - startTime) % duration;
      setAutoPlayhead((elapsed / duration) * 100);
      animationFrameId = requestAnimationFrame(update);
    };

    animationFrameId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(animationFrameId);
  }, [scrubbed]);

  const playheadPos = scrubbed ? remap(p, 0.1, 0.9) * 100 : autoPlayhead;
  const currentIdx = Math.floor((playheadPos / 100) * totalBars);
  const activeSegment = currentIdx >= 12 && currentIdx <= 16;

  return (
    <div className="animation-container">
      <div className="premium-window">
        <div className="premium-window__header">
          <div className="window-dots">
            <span className="window-dot red"></span>
            <span className="window-dot yellow"></span>
            <span className="window-dot green"></span>
          </div>
          <span className="window-title">Heatmap Analytics</span>
        </div>
        <div className="premium-window__body">
          <div className="youtube-player-layout">
            {/* Player mockup */}
            <div className="yt-video-screen">
              <div className="yt-player-center">
                <button className="yt-play-capsule">
                  <SeekPlayIcon />
                </button>
              </div>
              <div className={`yt-event-flag ${activeSegment ? "active" : ""}`}>
                Spike: Pitch Hook
              </div>
              <div className="yt-playbar-controls">
                <div className="yt-playbar-fill" style={{ width: `${playheadPos}%` }}>
                  <div className="yt-playbar-handle"></div>
                </div>
              </div>
            </div>

            {/* Heatmap waveform below */}
            <div className="yt-heatmap-timeline">
              <div className="yt-heatmap-bars">
                {/* Seek playhead */}
                <div className="yt-timeline-playhead" style={{ left: `${playheadPos}%` }}></div>

                {/* Real-time Heatmap click marker tooltip */}
                <div
                  className={`yt-timeline-popover ${activeSegment ? "active" : ""}`}
                  style={{ left: "46%" }}
                >
                  <div className="yt-timeline-popover__dot"></div>
                  <span>04:12 - VSL Pitch: 312 Clicks</span>
                </div>

                {clickWave.map((h, i) => {
                  const barPosPercent = (i / totalBars) * 100;
                  const isPassed = playheadPos > barPosPercent;
                  const isHot = i >= 13 && i <= 15;

                  let barClass = "yt-heatmap-bar";
                  if (isPassed) barClass += " passed";
                  if (isHot) barClass += " hotspot";
                  if (isHot && activeSegment) barClass += " active";

                  return (
                    <div
                      key={i}
                      className={barClass}
                      style={{ height: `${h}%` }}
                    ></div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// 4. ONE DASHBOARD FOR EVERYTHING (HIGH FIDELITY)
//    Keeps its tasteful CSS autoplay entrance; progress accepted but unused.
// ──────────────────────────────────────────────────────────────────────────
export function DashboardAnimation(_props: AnimProps) {
  return (
    <div className="animation-container">
      <div className="premium-window">
        <div className="premium-window__header">
          <div className="window-dots">
            <span className="window-dot red"></span>
            <span className="window-dot yellow"></span>
            <span className="window-dot green"></span>
          </div>
          <span className="window-title">Creator Hub Analytics</span>
        </div>
        <div className="premium-window__body">
          <div className="premium-dashboard">
            {/* Sparkline Revenue widget */}
            <div className="dashboard-widget wide">
              <div className="widget-label-row">
                <span className="widget-title">Gross Revenue</span>
                <span className="widget-period">Live</span>
              </div>
              <div className="widget-metric-row">
                <span className="widget-main-value">$45,800.00</span>
                <span className="widget-delta">↑ +24.8%</span>
              </div>

              <div className="widget-sparkline-box">
                <svg className="sparkline-svg" viewBox="0 0 200 45">
                  <defs>
                    <linearGradient id="dashboard-chart-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    className="sparkline-path"
                    d="M0,38 Q22,22 45,32 T90,12 T135,22 T180,6 L200,4"
                  />
                  <path
                    className="sparkline-fill"
                    d="M0,38 Q22,22 45,32 T90,12 T135,22 T180,6 L200,4 L200,45 L0,45 Z"
                  />
                </svg>
              </div>
            </div>

            {/* Funnel Conversion widget */}
            <div className="dashboard-widget">
              <div className="widget-label-row">
                <span className="widget-title">Funnel Flow</span>
              </div>
              <div className="funnel-container">
                <div className="funnel-step">
                  <div className="funnel-step-meta">
                    <span>Watchers</span>
                    <span>100%</span>
                  </div>
                  <div className="funnel-progress-track">
                    <div className="funnel-progress-fill" style={{ "--target-w": "100%" } as React.CSSProperties}></div>
                  </div>
                </div>
                <div className="funnel-step">
                  <div className="funnel-step-meta">
                    <span>Clicks</span>
                    <span>62%</span>
                  </div>
                  <div className="funnel-progress-track">
                    <div className="funnel-progress-fill" style={{ "--target-w": "62%" } as React.CSSProperties}></div>
                  </div>
                </div>
                <div className="funnel-step">
                  <div className="funnel-step-meta">
                    <span>Buyers</span>
                    <span>28%</span>
                  </div>
                  <div className="funnel-progress-track">
                    <div className="funnel-progress-fill" style={{ "--target-w": "28%" } as React.CSSProperties}></div>
                  </div>
                </div>
              </div>
            </div>

            {/* Distribution/Traffic widget */}
            <div className="dashboard-widget">
              <div className="widget-label-row">
                <span className="widget-title">Sources</span>
              </div>
              <div className="distribution-bars">
                <div className="distribution-col" title="YouTube">
                  <div className="distribution-fill" style={{ "--target-h": "85%" } as React.CSSProperties}></div>
                </div>
                <div className="distribution-col" title="Instagram">
                  <div className="distribution-fill" style={{ "--target-h": "60%" } as React.CSSProperties}></div>
                </div>
                <div className="distribution-col" title="X Twitter">
                  <div className="distribution-fill" style={{ "--target-h": "40%" } as React.CSSProperties}></div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// 5. EXIT POPUP SPLIT ANIMATION
// ──────────────────────────────────────────────────────────────────────────
export function ExitPopupAnimation({ progress }: AnimProps) {
  const { p, scrubbed } = useScrub(progress);

  // Autoplay state (used only when not scrubbed).
  const [autoScreen, setAutoScreen] = useState(1);
  const [autoCursor, setAutoCursor] = useState({ x: 30, y: 70 });
  const [autoPopup, setAutoPopup] = useState(false);

  useEffect(() => {
    if (scrubbed) return;
    let interval: any;
    let timeout: any;

    const animateCycle = () => {
      setAutoPopup(false);
      setAutoCursor({ x: 30, y: 70 });

      let curX = 30;
      let curY = 70;
      const cursorInterval = setInterval(() => {
        if (curY > 5) {
          curX -= 1.8;
          curY -= 5.5;
          setAutoCursor({ x: curX, y: curY });
        } else {
          clearInterval(cursorInterval);
          setAutoPopup(true);
        }
      }, 55);

      timeout = setTimeout(() => {
        setAutoScreen((prev) => (prev === 1 ? 2 : 1));
      }, 4800);
    };

    interval = setInterval(animateCycle, 5600);
    animateCycle();

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [scrubbed]);

  // Scrubbed derivation: cursor drifts to the corner, popup fires, then the
  // panel switches from high-intent to early-bounce near the end.
  const reveal = remap(p, 0.2, 0.55);
  const cursorTranslate = scrubbed
    ? { x: 30 - reveal * 54, y: 70 - reveal * 65 }
    : autoCursor;
  const popupActive = scrubbed ? p > 0.55 : autoPopup;
  const activeScreen = scrubbed ? (p > 0.82 ? 2 : 1) : autoScreen;

  return (
    <div className="animation-container">
      <div className="premium-window">
        <div className="premium-window__header">
          <div className="window-dots">
            <span className="window-dot red"></span>
            <span className="window-dot yellow"></span>
            <span className="window-dot green"></span>
          </div>
          <span className="window-title">Personalization Sandbox</span>
        </div>
        <div className="premium-window__body" style={{ padding: "8px" }}>
          <div className="exit-split-layout">

            {/* Pane 1: High Intent */}
            <div className="exit-pane" style={{ opacity: activeScreen === 1 ? 1 : 0.45 }}>
              <div className="exit-pane-header">
                <span className="exit-pane-title">82% Watchtime</span>
                <span className="exit-pane-status high">High Intent</span>
              </div>
              <div className="exit-pane-body">
                <div className="pane-page-mock">
                  <div className="pane-mock-line w-75"></div>
                  <div className="pane-mock-line w-45"></div>
                </div>

                {activeScreen === 1 && (
                  <div
                    className="exit-sim-cursor"
                    style={{ transform: `translate(${cursorTranslate.x}px, ${cursorTranslate.y}px)` }}
                  >
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
                      <path d="M4 3l16 16-7 .5-4 4.5z" />
                    </svg>
                  </div>
                )}

                {/* Offer Modal */}
                <div className={`exit-glass-popup ${activeScreen === 1 && popupActive ? "active" : ""}`}>
                  <div className="popup-tag-badge">Special Incentive</div>
                  <div className="popup-headline">Split Payment Unlocked</div>
                  <div className="popup-copy">Get instant access for just 3 installments of $49.</div>
                  <div className="popup-action-btn">Unlock Split Pay</div>
                </div>
              </div>
            </div>

            {/* Pane 2: Low Intent */}
            <div className="exit-pane" style={{ opacity: activeScreen === 2 ? 1 : 0.45 }}>
              <div className="exit-pane-header">
                <span className="exit-pane-title">5s Bounce</span>
                <span className="exit-pane-status low">Early Bounce</span>
              </div>
              <div className="exit-pane-body">
                <div className="pane-page-mock">
                  <div className="pane-mock-line w-75"></div>
                  <div className="pane-mock-line w-45"></div>
                </div>

                {activeScreen === 2 && (
                  <div
                    className="exit-sim-cursor"
                    style={{ transform: `translate(${cursorTranslate.x}px, ${cursorTranslate.y}px)` }}
                  >
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
                      <path d="M4 3l16 16-7 .5-4 4.5z" />
                    </svg>
                  </div>
                )}

                {/* Lead Magnet Modal */}
                <div className={`exit-glass-popup ${activeScreen === 2 && popupActive ? "active" : ""}`}>
                  <div className="popup-tag-badge">Free Resource</div>
                  <div className="popup-headline">Grab Our Cheatsheet</div>
                  <div className="popup-copy">Download our 5-Step Creator Blueprint for free.</div>
                  <div className="popup-action-btn">Download Guide</div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}
