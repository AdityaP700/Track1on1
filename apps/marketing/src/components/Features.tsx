import { useEffect, useRef, useState } from "react";
import "./Features.css";

const ASSETS = {
  arch: "/assets/features-arch.png",       
};

const PILLARS_LIST = [
  {
    id: "attrib",
    title: "Attribution Dashboard",
    desc: "Connect every course sale or booking back to the exact video, reel, or tweet that caused it. Supports 5 models.",
    icon: "📈"
  },
  {
    id: "journey",
    title: "Journey Intelligence",
    desc: "Stitch anonymous platform touches into a single timeline map. Watch customer behavior across multiple days.",
    icon: "🗺️"
  },
  {
    id: "insta",
    title: "Instagram DM Attribution",
    desc: "Track keywords to conversational auto-DMs, custom tracking links, and ultimate checkouts.",
    icon: "💬"
  },
  {
    id: "yt",
    title: "YouTube Timestamps",
    desc: "Pinpoint the exact second in your video where people click links. See what content is doing the selling.",
    icon: "🎥"
  },
  {
    id: "crm",
    title: "Content CRM",
    desc: "Click any customer to see their path. Or click any video to see all buyers it generated. Bi-directional value mapping.",
    icon: "👥"
  },
  {
    id: "score",
    title: "Content Value Scoring",
    desc: "Automatically grade every post on its direct revenue influence. Focus on what gets cash, not just views.",
    icon: "🏆"
  },
  {
    id: "reddit",
    title: "Reddit Revenue Intel",
    desc: "Track which subreddits and posts generate leads and sales. Discover high-converting communities.",
    icon: "🤖"
  },
  {
    id: "twitter",
    title: "X (Twitter) DM Flows",
    desc: "Send automated messages to comment triggers on your tweets, fully tracking click-throughs and LTV.",
    icon: "🐦"
  },
  {
    id: "linkedin",
    title: "LinkedIn Auto-DMs",
    desc: "Automate direct message sequences from post comment triggers to capture leads and attribute sales.",
    icon: "💼"
  },
  {
    id: "exit",
    title: "Smart Exit Personalization",
    desc: "Deliver custom overlays based on user behavior (e.g. watched 80% of VSL vs bounced in 5 seconds).",
    icon: "🚪"
  },
  {
    id: "spy",
    title: "Competitor Research",
    desc: "Analyze any account to discover top engagement hooks, video blueprint frameworks, and CTA copies.",
    icon: "🔍"
  }
];

export default function Features() {
  const sectionRef = useRef<HTMLElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [isArchVisible, setIsArchVisible] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      const section = sectionRef.current;
      if (!section) return;

      const rect = section.getBoundingClientRect();
      const winH = window.innerHeight;

      const startPoint = winH * 0.95;
      const endPoint = winH * 0.15;

      const progress = (startPoint - rect.top) / (startPoint - endPoint);
      setScrollProgress(Math.min(1, Math.max(0, progress)));
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsArchVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12 }
    );

    if (sectionRef.current) {
      observer.observe(sectionRef.current);
    }

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener("scroll", handleScroll);
      observer.disconnect();
    };
  }, []);

  const getCardStyles = (index: number) => {
    const delayFactor = index * 0.035; 
    const localProgress = Math.min(1, Math.max(0, (scrollProgress - delayFactor) / (1 - delayFactor)));

    const translateY = (1 - localProgress) * 35; 
    const scale = 0.97 + localProgress * 0.03;    

    return {
      transform: `translateY(${translateY}px) scale(${scale})`,
      opacity: localProgress,
    };
  };

  const handleCardClick = (id: string) => {
    const el = document.getElementById("pillar-showcase");
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
      setTimeout(() => {
        const event = new CustomEvent("changePillarTab", { detail: id });
        window.dispatchEvent(event);
      }, 400); // Wait for scroll animation to proceed
    }
  };

  return (
    <section 
      className={`features glass-bg ${isArchVisible ? "features--visible" : ""}`} 
      id="features" 
      ref={sectionRef}
    >
      {/* Arch decoration */}
      <div className="features__arch-wrap" aria-hidden="true">
        <img src={ASSETS.arch} alt="" className="features__arch-img" />
        <div className="features__arch-label">Intelligence</div>
      </div>

      {/* Heading */}
      <div className="features__head">
        <h2 className="features__title">
          11 Core Pillars of<br />Revenue Intelligence
        </h2>
        <p className="features__sub">
          Click any of the pillars below to instantly see and interact with<br />
          its dashboard capabilities in the interactive preview sandbox below.
        </p>
      </div>

      {/* Grid Container */}
      <div className="features__container">
        <div className="features__grid">
          {PILLARS_LIST.map((pillar, i) => (
            <div 
              key={pillar.id} 
              className="feat-card cursor-pointer"
              style={getCardStyles(i)}
              onClick={() => handleCardClick(pillar.id)}
            >
              <div className="feat-card__icon-wrap">
                <span className="feat-card__icon">{pillar.icon}</span>
              </div>
              <div className="feat-card__body">
                <h3 className="feat-card__title">{pillar.title}</h3>
                <p className="feat-card__desc">{pillar.desc}</p>
                <span className="feat-card__link">Interact with demo →</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}