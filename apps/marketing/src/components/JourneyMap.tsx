import { motion } from "framer-motion";
import { 
  IconBrandYoutube, 
  IconBrandInstagram, 
  IconLink, 
  IconCreditCard, 
  IconUser, 
  IconArrowRight 
} from "@tabler/icons-react";
import "./JourneyMap.css";

interface Touchpoint {
  day: string;
  title: string;
  subtitle: string;
  details: string;
  icon: React.ReactNode;
  color: string;
  highlightColor: string;
}

const TOUCHPOINTS: Touchpoint[] = [
  {
    day: "Day 1",
    title: "YouTube View",
    subtitle: "Anonymous Visitor",
    details: "Watched 8 mins of 'Scaling to $10M' • Device Fingerprint logged",
    icon: <IconBrandYoutube size={20} stroke={1.5} />,
    color: "rgba(239, 68, 68, 0.15)",
    highlightColor: "rgb(239, 68, 68)"
  },
  {
    day: "Day 3",
    title: "Instagram DM",
    subtitle: "Keyword 'GROWTH' Triggered",
    details: "Interactive flow delivered tracked SmartLink automatically",
    icon: <IconBrandInstagram size={20} stroke={1.5} />,
    color: "rgba(236, 72, 153, 0.15)",
    highlightColor: "rgb(236, 72, 153)"
  },
  {
    day: "Day 8",
    title: "SmartLink Click",
    subtitle: "Identities Stitched",
    details: "Cookie matched to Fingerprint. Graph merged into Canonical ID #2948",
    icon: <IconLink size={20} stroke={1.5} />,
    color: "rgba(99, 102, 241, 0.15)",
    highlightColor: "rgb(99, 102, 241)"
  },
  {
    day: "Day 15",
    title: "Stripe Purchase",
    subtitle: "Revenue Attributed",
    details: "Purchased Mastermind Program ($2,500 LTV) • First-Touch: YouTube (40%)",
    icon: <IconCreditCard size={20} stroke={1.5} />,
    color: "rgba(16, 185, 129, 0.15)",
    highlightColor: "rgb(16, 185, 129)"
  }
];

export default function JourneyMap() {
  return (
    <div className="journey-map glass-card">
      <div className="journey-map__header">
        <div className="journey-map__user">
          <div className="journey-map__avatar">
            <IconUser size={18} stroke={1.5} />
          </div>
          <div className="journey-map__user-info">
            <span className="journey-map__username">brian_growth_consulting</span>
            <span className="journey-map__user-status">Canonical ID: #2948</span>
          </div>
        </div>
        <div className="journey-map__badge">
          <span className="journey-map__badge-pulse" />
          Attributed LTV: $2,500
        </div>
      </div>

      <div className="journey-map__timeline">
        <div className="journey-map__line" />
        
        {TOUCHPOINTS.map((pt, index) => (
          <motion.div 
            key={index}
            className="journey-map__node"
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ delay: index * 0.2, duration: 0.5 }}
          >
            <div className="journey-map__node-left">
              <span className="journey-map__day">{pt.day}</span>
              <div 
                className="journey-map__icon-wrap" 
                style={{ 
                  backgroundColor: pt.color, 
                  color: pt.highlightColor,
                  boxShadow: `0 0 12px ${pt.color}`
                }}
              >
                {pt.icon}
              </div>
            </div>
            
            <div className="journey-map__node-right glass-card">
              <div className="journey-map__node-header">
                <h4 className="journey-map__node-title">{pt.title}</h4>
                <IconArrowRight size={14} className="journey-map__node-arrow" />
              </div>
              <p className="journey-map__node-subtitle">{pt.subtitle}</p>
              <p className="journey-map__node-details">{pt.details}</p>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
