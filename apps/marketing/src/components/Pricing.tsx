import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { IconX, IconCheck } from "@tabler/icons-react";
import "./Pricing.css";

const PLANS = [
  {
    id: "pro",
    name: "Pro",
    tagline: "Best for solo creators just getting started.",
    monthly: { price: 149, original: 298, saving: "50% off", annual: 470 },
    yearly:  { price: 119, original: 238, saving: "60% off", annual: 376 },
    guarantee: "Make $3,278+ or you don't pay (11× your investment)",
    featured: false,
    features: [
      "1 YouTube channel",
      "1 Instagram account",
      "1 Twitter (X) account",
      "Up to 5,000 clicks / month",
      "150 Smart Tracking Links",
      "Up to 3 team members",
      "Auto-deployed Smart Links — no setup needed",
      "15,000 Twitter (X) Auto DMs / month",
      "15,000 Instagram Auto DMs / month",
      "Full revenue attribution per post",
      "YouTube click timestamp tracking",
      "Visitor behavior tracking (scroll, watch time, hover)",
      "Multi-video buyer journey tracking",
      "Per-video financial reports",
      "Basic reporting dashboard",
      "Exportable reports",
      "Exit-intent intelligence",
      "Lead source tagging",
    ],
  },
  {
    id: "max",
    name: "Max",
    tagline: "Best for creators scaling to multiple platforms.",
    monthly: { price: 298, original: 498, saving: "40% off", annual: 1239 },
    yearly:  { price: 238, original: 398, saving: "52% off", annual: 991 },
    guarantee: "Make $4,980+ or you don't pay (10× your investment)",
    featured: true,
    features: [
      "Everything in Pro, plus:",
      "Up to 3 YouTube channels",
      "Up to 2 Instagram accounts (30,000 DMs / month)",
      "Up to 2 Twitter (X) accounts (30,000 DMs / month)",
      "Up to 25,000 clicks / month",
      "350 Smart Tracking Links",
      "Up to 10 team members",
      "Advanced reporting dashboard",
      "Revenue trends & performance over time",
      "Top-performing content insights across all platforms",
      "Lead journey depth analysis",
      "Competitor content intelligence",
      "Content Outliner — ready-made post outlines",
      "Priority tracking processing",
      "Audience segmentation (buyers vs hesitant vs wrong fit)",
      "VSL drop-off map",
    ],
  },
  {
    id: "agency",
    name: "Agency",
    tagline: "Best for agencies managing multiple creators.",
    monthly: { price: 908, original: 1298, saving: "30% off", annual: 1779 },
    yearly:  { price: 726, original: 1038, saving: "44% off", annual: 1423 },
    guarantee: "Make $10,384+ or you don't pay (8× your investment)",
    featured: false,
    features: [
      "Everything in Max, plus:",
      "10+ YouTube channels",
      "Unlimited Instagram & Twitter accounts",
      "100,000+ clicks / month",
      "500–2,000+ Smart Tracking Links",
      "5–20 team members",
      "Multi-client dashboard",
      "45,000 Twitter (X) Auto DMs / month",
      "45,000 Instagram Auto DMs / month",
      "Agency view across all accounts",
      "Advanced filtering & attribution",
      "Historical performance tracking",
      "White-label reporting for clients",
      "Custom Smart Link domains",
      "Dedicated onboarding call",
      "Priority support — response within 2 hours",
      "Quarterly strategy review call",
    ],
  },
];

function CheckIcon({ featured }: { featured: boolean }) {
  return (
    <svg className="pricing__check-icon" width="15" height="12" viewBox="0 0 15 12" fill="none">
      <path
        d="M1 6L5.5 10.5L14 1"
        stroke={featured ? "#6d28d9" : "#8B5CF6"}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function Pricing() {
  const [yearly, setYearly] = useState(false);
  
  // Waitlist form states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    platform: "",
    revenue: ""
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitStatus, setSubmitStatus] = useState<"idle" | "loading" | "success">("idle");

  const openWaitlist = (planName: string) => {
    setSelectedPlan(planName);
    setErrors({});
    setSubmitStatus("idle");
    setIsModalOpen(true);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};

    if (!formData.name.trim()) newErrors.name = "Name is required";
    if (!formData.email.trim()) {
      newErrors.email = "Email is required";
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      newErrors.email = "Please enter a valid email address";
    }
    if (!formData.platform) newErrors.platform = "Please select a platform";
    if (!formData.revenue) newErrors.revenue = "Please select your monthly revenue range";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setSubmitStatus("loading");
    
    // Simulate API request to store waitlist candidate
    setTimeout(() => {
      setSubmitStatus("success");
      // Save locally
      const waitlist = JSON.parse(localStorage.getItem("track1on1_waitlist") || "[]");
      waitlist.push({ ...formData, plan: selectedPlan, timestamp: new Date().toISOString() });
      localStorage.setItem("track1on1_waitlist", JSON.stringify(waitlist));
      
      // Clear form
      setFormData({ name: "", email: "", platform: "", revenue: "" });

      // Auto close after success
      setTimeout(() => {
        setIsModalOpen(false);
      }, 2500);
    }, 1500);
  };

  return (
    <section id="pricing" className="pricing glass-bg">

      {/* Section heading */}
      <div className="pricing__head">
        <span className="pricing__section-label">Pricing</span>
        <h2 className="pricing__section-title">
          Simple, transparent pricing
        </h2>
        <p className="pricing__section-sub">
          Choose the plan that fits your growth stage. Cancel anytime.
        </p>
      </div>

      {/* Toggle */}
      <div className="pricing__toggle">
        <span className={`pricing__toggle-label ${!yearly ? "pricing__toggle-label--active" : ""}`}>Monthly</span>

        <button
          className="pricing__switch"
          onClick={() => setYearly(v => !v)}
          aria-label="Toggle billing"
        >
          <span className={`pricing__knob ${yearly ? "pricing__knob--on" : ""}`} />
        </button>

        <span className={`pricing__toggle-label pricing__yearly-badge ${yearly ? "pricing__yearly-badge--active" : ""}`}>
          Yearly (-20%)
        </span>
      </div>

      {/* Cards */}
      <div className="pricing__grid">
        {PLANS.map((plan) => {
          const b = yearly ? plan.yearly : plan.monthly;
          return (
            <div key={plan.id} className={`pricing__card ${plan.featured ? "pricing__card--featured" : ""}`}>
              <div className="pricing__card-body">

                <h3 className="pricing__name">{plan.name}</h3>
                <p className="pricing__tagline">{plan.tagline}</p>
                <div className={`pricing__divider ${plan.featured ? "pricing__divider--light" : ""}`} />

                <div className="pricing__price-row">
                  <span className="pricing__price">${b.price}</span>
                </div>
                <p className="pricing__price-sub">
                  per month —{" "}
                  <span className="pricing__original">${b.original}</span>{" "}
                  {b.saving}
                </p>
                <p className={`pricing__annual ${plan.featured ? "pricing__annual--light" : ""}`}>
                  ${b.annual.toLocaleString()} Annually · Save 20%
                </p>

                <button 
                  className="pricing__cta cursor-pointer border-none"
                  onClick={() => openWaitlist(plan.name)}
                >
                  Join Waitlist ↗
                </button>

                <p className={`pricing__guarantee ${plan.featured ? "pricing__guarantee--light" : ""}`}>
                  💰 Our guarantee: {plan.guarantee}
                </p>

                <div className={`pricing__divider ${plan.featured ? "pricing__divider--light" : ""}`} />

                <p className={`pricing__includes ${plan.featured ? "pricing__includes--light" : ""}`}>Includes:</p>
                <ul className="pricing__features">
                  {plan.features.map((feat, i) => (
                    <li key={i} className="pricing__feature-row">
                      <CheckIcon featured={plan.featured} />
                      <span className={`pricing__feature-text ${plan.featured ? "pricing__feature-text--light" : ""}`}>
                        {feat}
                      </span>
                    </li>
                  ))}
                </ul>

              </div>
            </div>
          );
        })}
      </div>

      {/* Waitlist Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="pricing-modal-overlay">
            <motion.div 
              className="pricing-modal-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)}
            />
            
            <motion.div 
              className="pricing-modal glass-card"
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
            >
              <button className="pricing-modal__close" onClick={() => setIsModalOpen(false)}>
                <IconX size={18} />
              </button>

              {submitStatus === "success" ? (
                <div className="pricing-modal__success">
                  <div className="pricing-modal__success-icon">
                    <IconCheck size={32} />
                  </div>
                  <h3>You&apos;re on the list!</h3>
                  <p>
                    Thank you for applying to the <strong>Track 1ON1</strong> beta waitlist for the <strong>{selectedPlan} Plan</strong>. 
                    We will review your submission and reach out shortly.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleFormSubmit} className="pricing-modal__form">
                  <div className="pricing-modal__head">
                    <h3>Join {selectedPlan} Waitlist</h3>
                    <p>Apply for the Revenue Intelligence OS beta program.</p>
                  </div>

                  <div className="pricing-modal__field">
                    <label htmlFor="name">Full Name</label>
                    <input 
                      type="text" 
                      id="name"
                      name="name" 
                      placeholder="Jane Doe"
                      value={formData.name}
                      onChange={handleInputChange}
                      className={errors.name ? "error" : ""}
                    />
                    {errors.name && <span className="error-text">{errors.name}</span>}
                  </div>

                  <div className="pricing-modal__field">
                    <label htmlFor="email">Email Address</label>
                    <input 
                      type="email" 
                      id="email"
                      name="email" 
                      placeholder="jane@company.com"
                      value={formData.email}
                      onChange={handleInputChange}
                      className={errors.email ? "error" : ""}
                    />
                    {errors.email && <span className="error-text">{errors.email}</span>}
                  </div>

                  <div className="pricing-modal__field">
                    <label htmlFor="platform">Primary Channel / Platform</label>
                    <select 
                      id="platform" 
                      name="platform"
                      value={formData.platform}
                      onChange={handleInputChange}
                      className={errors.platform ? "error" : ""}
                    >
                      <option value="">Select Platform</option>
                      <option value="youtube">YouTube</option>
                      <option value="instagram">Instagram</option>
                      <option value="twitter">X / Twitter</option>
                      <option value="linkedin">LinkedIn</option>
                      <option value="other">Other / Multi-Platform</option>
                    </select>
                    {errors.platform && <span className="error-text">{errors.platform}</span>}
                  </div>

                  <div className="pricing-modal__field">
                    <label htmlFor="revenue">Estimated Monthly Revenue</label>
                    <select 
                      id="revenue" 
                      name="revenue"
                      value={formData.revenue}
                      onChange={handleInputChange}
                      className={errors.revenue ? "error" : ""}
                    >
                      <option value="">Select Revenue</option>
                      <option value="0-5k">$0 - $5,000</option>
                      <option value="5k-20k">$5,000 - $20,000</option>
                      <option value="20k-100k">$20,000 - $100,000</option>
                      <option value="100k+">$100,000+</option>
                    </select>
                    {errors.revenue && <span className="error-text">{errors.revenue}</span>}
                  </div>

                  <button 
                    type="submit" 
                    className="pricing-modal__submit"
                    disabled={submitStatus === "loading"}
                  >
                    {submitStatus === "loading" ? "Submitting Application..." : "Submit Beta Application"}
                  </button>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </section>
  );
}