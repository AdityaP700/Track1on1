import { useEffect, useState } from "react";
import { LiquidButton } from "./ui/liquid-glass-button";
import JourneyMap from "./JourneyMap";
import "./Hero.css";

const ICON_SRC = "/assets/diamond-icon.png";

export default function Hero() {
  const [iconError, setIconError] = useState(false);
  const [revenue, setRevenue] = useState(4198245.20);

  // Live counter simulation ticking up randomly
  useEffect(() => {
    const timer = setInterval(() => {
      setRevenue((prev) => prev + parseFloat((Math.random() * 12 + 1.5).toFixed(2)));
    }, 2800);
    return () => clearInterval(timer);
  }, []);

  const formatRevenue = (val: number) => {
    return val.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  return (
    <section className="hero glass-bg">
      {/* Purple ambient blobs */}
      <div className="hero__blob" aria-hidden="true" />
      <div className="hero__blob-2" aria-hidden="true" />

      <div className="hero__layout">
        {/* ── Left: text content ── */}
        <div className="hero__content">
          {/* Badge */}
          <div className="hero__badge">
            <span className="hero__badge-new">New</span>
            <span className="hero__badge-label">Revenue Intelligence OS</span>
          </div>

          {/* Headline */}
          <h1 className="hero__title">
            The Revenue
            <br />
            <em>Intelligence OS</em>
            <span className="hero__inline-icon">
              {!iconError ? (
                <img
                  src={ICON_SRC}
                  alt=""
                  onError={() => setIconError(true)}
                />
              ) : (
                <span className="hero__inline-icon-fallback">◆</span>
              )}
            </span>
            <br />
            for Creator Brands
          </h1>

          {/* Subtext */}
          <p className="hero__sub">
            Stop posting blind. Track 1ON1 connects every sale back to the content that caused it
            across YouTube, Instagram, X, and Reddit.
          </p>

          {/* Buttons */}
          <div className="hero__btns">
            <LiquidButton
              size="xl"
              variant="purple"
              className="min-w-[200px] px-12" 
              onClick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' })}
            >
              Join Waitlist<span style={{ display:'inline-block', transform:'rotate(-45deg)', fontSize:'16px' }}>↗</span>
            </LiquidButton>
            <a 
              href="#pillar-showcase" 
              className="btn-outline"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('pillar-showcase')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              See Live Demo
            </a>
          </div>

          {/* Trust row with live counter */}
          <div className="hero__trust">
            <div className="hero__counter">
              <span className="hero__counter-label">Attributed Revenue Tracked:</span>
              <span className="hero__counter-value">${formatRevenue(revenue)}</span>
            </div>
            <div className="hero__trust-stars">
              <div className="hero__stars">
                {[1,2,3,4,5].map((i) => (
                  <span key={i} className="hero__star">★</span>
                ))}
              </div>
              <span className="hero__trust-score">4.9/5 Trust Score</span>
            </div>
          </div>
        </div>

        {/* ── Right: Journey Map visualizer ── */}
        <div className="hero__visual">
          <JourneyMap />
        </div>
      </div>
    </section>
  );
}

