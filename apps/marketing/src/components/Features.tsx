import { useEffect, useRef, useState } from "react";
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  useMotionValue,
  type MotionValue,
} from "framer-motion";
import "./Features.css";
import {
  AttributionAnimation,
  SpyAnimation,
  TimestampsAnimation,
  DashboardAnimation,
  ExitPopupAnimation,
} from "./FeatureAnimations";

const ASSETS = {
  arch: "/assets/features-arch.png",
};

type CardDef = {
  id: string;
  title: string;
  desc: string;
  wide?: boolean;
};

const topCards: CardDef[] = [
  {
    id: "attribution",
    title: "See Which Post Made You Money",
    desc: "Every time someone buys your course, Track 1on1 shows you exactly which Instagram reel, YouTube video, or tweet sent them to you. No more guessing which content is actually working.",
  },
  {
    id: "spy",
    title: "Spy on What's Working in Your Niche",
    desc: "Type in any competitor's account. Track 1on1 will show you which of their posts get the most views and engagement, then give you a content outline so you can create your own version of their best content.",
  },
  {
    id: "timestamps",
    title: "YouTube Click Timestamps",
    desc: "See the exact minute in your YouTube video where people paused and clicked the link to your page. Now you know which part of your video is doing the selling—and you can make more of it.",
  },
];

const bottomCards: CardDef[] = [
  {
    id: "dashboard",
    title: "One Dashboard for Everything",
    desc: "See all your numbers in one place—which content made the most money, how long it takes someone to go from watching your video to buying, and which platform is sending you the best buyers.",
    wide: true,
  },
  {
    id: "popups",
    title: "Smart Exit Popups",
    desc: "When someone is about to leave your page, Track 1on1 shows them the right message based on what they actually did. Watched 80% but didn't buy? They get a payment plan. Bounced early? They get a free lead magnet.",
    wide: false,
  },
];

function renderFeatureVisual(id: string, progress: MotionValue<number>) {
  switch (id) {
    case "attribution":
      return <AttributionAnimation progress={progress} />;
    case "spy":
      return <SpyAnimation progress={progress} />;
    case "timestamps":
      return <TimestampsAnimation progress={progress} />;
    case "dashboard":
      return <DashboardAnimation progress={progress} />;
    case "popups":
      return <ExitPopupAnimation progress={progress} />;
    default:
      return null;
  }
}

function FeatureCard({
  card,
  index,
  rowOffset,
}: {
  card: CardDef;
  index: number;
  rowOffset: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Scroll progress of THIS card through the viewport (0 entering → 1 leaving).
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  // Smooth it so the scrubbed demos don't feel twitchy on fast scrolls.
  const progress = useSpring(scrollYProgress, {
    stiffness: 90,
    damping: 28,
    mass: 0.5,
  });

  // Subtle parallax + scale on the inner demo window as the card travels.
  const innerY = useTransform(progress, [0, 0.5, 1], [10, 0, -10]);
  const innerScale = useTransform(progress, [0, 0.5, 1], [1.05, 1.08, 1.05]);

  // Pointer-driven 3D tilt.
  const rotateXRaw = useMotionValue(0);
  const rotateYRaw = useMotionValue(0);
  const rotateX = useSpring(rotateXRaw, { stiffness: 220, damping: 18 });
  const rotateY = useSpring(rotateYRaw, { stiffness: 220, damping: 18 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    rotateYRaw.set(px * 6);
    rotateXRaw.set(-py * 6);
  };
  const handlePointerLeave = () => {
    rotateXRaw.set(0);
    rotateYRaw.set(0);
  };

  return (
    <motion.div
      ref={ref}
      className={`feat-card ${card.wide ? "feat-card--wide" : ""}`}
      initial={{ opacity: 0, y: 46 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -12% 0px" }}
      transition={{
        duration: 0.7,
        ease: [0.16, 1, 0.3, 1],
        delay: (index + rowOffset) * 0.08,
      }}
      whileHover={{ y: -6 }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ rotateX, rotateY, transformPerspective: 900 }}
    >
      <div className="feat-card__img-wrap">
        <motion.div
          className="feat-anim-parallax"
          style={{ y: innerY, scale: innerScale }}
        >
          {renderFeatureVisual(card.id, progress)}
        </motion.div>
      </div>
      <div className="feat-card__body">
        <h3 className="feat-card__title">{card.title}</h3>
        <p className="feat-card__desc">{card.desc}</p>
      </div>
    </motion.div>
  );
}

export default function Features() {
  const sectionRef = useRef<HTMLElement>(null);
  const [isArchVisible, setIsArchVisible] = useState(false);

  useEffect(() => {
    // Intersection Observer to trigger the isolated arch sunrise animation once.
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

    return () => observer.disconnect();
  }, []);

  return (
    <section
      className={`features glass-bg ${isArchVisible ? "features--visible" : ""}`}
      id="features"
      ref={sectionRef}
    >
      {/* Arch decoration */}
      <div className="features__arch-wrap" aria-hidden="true">
        <img src={ASSETS.arch} alt="" className="features__arch-img" />
        <div className="features__arch-label">Features</div>
      </div>

      {/* Heading */}
      <div className="features__head">
        <h2 className="features__title">
          Know Exactly what's<br />making you Money
        </h2>
        <p className="features__sub">
          Connect every sale back to the content that caused<br />
          it — across YouTube, Instagram, and Twitter.
        </p>
      </div>

      {/* Cards */}
      <div className="features__container">
        {/* Top row — 3 equal columns */}
        <div className="features__row features__row--3">
          {topCards.map((card, i) => (
            <FeatureCard key={card.id} card={card} index={i} rowOffset={0} />
          ))}
        </div>

        {/* Bottom row — wide + narrow */}
        <div className="features__row features__row--2">
          {bottomCards.map((card, i) => (
            <FeatureCard key={card.id} card={card} index={i} rowOffset={1.5} />
          ))}
        </div>
      </div>
    </section>
  );
}
