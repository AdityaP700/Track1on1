import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  IconTrendingUp, 
  IconTimeline, 
  IconMessageCircle2, 
  IconClock, 
  IconUsers, 
  IconAward, 
  IconBrandReddit, 
  IconBrandTwitter, 
  IconBrandLinkedin, 
  IconMinimize, 
  IconSearch,
  IconArrowRight,
  IconCheck,
  IconShare
} from "@tabler/icons-react";
import "./PillarShowcase.css";

interface Pillar {
  id: string;
  name: string;
  shortDesc: string;
  icon: React.ReactNode;
  color: string;
}

const PILLARS: Pillar[] = [
  { id: "attrib", name: "Attribution Dashboard", shortDesc: "Link content to Stripe revenue", icon: <IconTrendingUp size={18} />, color: "#8B5CF6" },
  { id: "journey", name: "Journey Intelligence", shortDesc: "Timeline mapping for every buyer", icon: <IconTimeline size={18} />, color: "#3B82F6" },
  { id: "insta", name: "Instagram DM Attribution", shortDesc: "Keyword to checkout tracking", icon: <IconMessageCircle2 size={18} />, color: "#EC4899" },
  { id: "yt", name: "YouTube Click Timestamps", shortDesc: "Revenue mapped to video timeline", icon: <IconClock size={18} />, color: "#EF4444" },
  { id: "crm", name: "Content CRM", shortDesc: "Bidirectional customer-post lookups", icon: <IconUsers size={18} />, color: "#10B981" },
  { id: "score", name: "Content Value Scoring", shortDesc: "Financial performance grading", icon: <IconAward size={18} />, color: "#F59E0B" },
  { id: "reddit", name: "Reddit Analytics", shortDesc: "Subreddit revenue leaderboards", icon: <IconBrandReddit size={18} />, color: "#FF4500" },
  { id: "twitter", name: "X (Twitter) DM Flows", shortDesc: "Tweet-to-revenue automation", icon: <IconBrandTwitter size={18} />, color: "#14171A" },
  { id: "linkedin", name: "LinkedIn Auto-DMs", shortDesc: "Comment-triggered lead capture", icon: <IconBrandLinkedin size={18} />, color: "#0077B5" },
  { id: "exit", name: "Smart Exit Intent", shortDesc: "Behavior-triggered exit offers", icon: <IconMinimize size={18} />, color: "#6B7280" },
  { id: "spy", name: "Competitor Research", shortDesc: "Reverse-engineer winning formulas", icon: <IconSearch size={18} />, color: "#84CC16" }
];

export default function PillarShowcase() {
  const [activeTab, setActiveTab] = useState<string>("attrib");

  // State for specific mockups
  const [attribModel, setAttribModel] = useState<"first" | "last" | "decay">("first");
  const [competitorInput, setCompetitorInput] = useState("");
  const [competitorResult, setCompetitorResult] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [exitBehavior, setExitBehavior] = useState<"bounce" | "engaged">("bounce");
  const [activeCRMUser, setActiveCRMUser] = useState("brian");

  // Listen to external tab trigger (e.g. from Features cards)
  useEffect(() => {
    const handleTabChange = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      if (customEvent.detail) {
        setActiveTab(customEvent.detail);
      }
    };
    window.addEventListener("changePillarTab", handleTabChange);
    return () => window.removeEventListener("changePillarTab", handleTabChange);
  }, []);


  const runCompetitorAnalysis = () => {
    if (!competitorInput.trim()) return;
    setIsAnalyzing(true);
    setCompetitorResult(null);
    setTimeout(() => {
      setIsAnalyzing(false);
      setCompetitorResult({
        handle: competitorInput.startsWith("@") ? competitorInput : `@${competitorInput}`,
        topHook: "The biggest lie in my niche...",
        views: "1.4M average",
        score: "94/100",
        estRevenue: "$24,500/post",
        blueprint: "1. Hook (0-5s): Subvert industry consensus. 2. Story (5-30s): Personal breakdown of the mistake. 3. Blueprint (30s+): Step-by-step fix. 4. Call to Action: Comment 'SYSTEM'."
      });
    }, 1200);
  };

  const getPillarColorStyle = (color: string) => {
    return {
      "--pillar-theme": color,
      "--pillar-theme-15": `${color}26`,
    } as React.CSSProperties;
  };

  return (
    <section className="showcase glass-bg" id="pillar-showcase">
      <div className="showcase__container">
        
        {/* Section Header */}
        <div className="showcase__head">
          <span className="showcase__label">Interactive Demo</span>
          <h2 className="showcase__title">The 11 Pillars of Track 1ON1</h2>
          <p className="showcase__sub">
            Explore the core features of the Revenue Intelligence OS. 
            Click any pillar to see how it operates in real-time.
          </p>
        </div>

        {/* Master Showcase Layout */}
        <div className="showcase__layout">
          
          {/* Left: Tabs List */}
          <div className="showcase__tabs-col">
            <div className="showcase__tabs-list">
              {PILLARS.map((p) => {
                const isActive = activeTab === p.id;
                return (
                  <button
                    key={p.id}
                    className={`showcase__tab-btn ${isActive ? "showcase__tab-btn--active" : ""}`}
                    onClick={() => setActiveTab(p.id)}
                    style={{
                      borderLeftColor: isActive ? p.color : "transparent"
                    }}
                  >
                    <div 
                      className="showcase__tab-icon"
                      style={{ 
                        backgroundColor: isActive ? `${p.color}18` : "transparent",
                        color: p.color
                      }}
                    >
                      {p.icon}
                    </div>
                    <div className="showcase__tab-text">
                      <span className="showcase__tab-name">{p.name}</span>
                      <span className="showcase__tab-desc">{p.shortDesc}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Mock UI Panel */}
          <div className="showcase__demo-col">
            <div className="showcase__demo-window glass-card">
              
              {/* Window chrome header */}
              <div className="showcase__demo-header">
                <div className="showcase__window-dots">
                  <span className="showcase__dot red" />
                  <span className="showcase__dot yellow" />
                  <span className="showcase__dot green" />
                </div>
                <div className="showcase__window-title">
                  track1on1.io/dashboard/{PILLARS.find(p => p.id === activeTab)?.id}
                </div>
                <div style={{ width: 42 }} />
              </div>

              {/* Dynamic Mock content */}
              <div className="showcase__demo-body">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTab}
                    initial={{ opacity: 0, y: 15 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -15 }}
                    transition={{ duration: 0.25 }}
                    className="showcase__demo-inner"
                  >
                    {/* 1. REVENUE ATTRIBUTION */}
                    {activeTab === "attrib" && (
                      <div className="mock-attrib" style={getPillarColorStyle("#8B5CF6")}>
                        <div className="mock-header-row">
                          <h3>Attribution Leaderboard</h3>
                          <div className="mock-toggle-group">
                            <button 
                              className={attribModel === "first" ? "active" : ""}
                              onClick={() => setAttribModel("first")}
                            >
                              First Touch
                            </button>
                            <button 
                              className={attribModel === "last" ? "active" : ""}
                              onClick={() => setAttribModel("last")}
                            >
                              Last Touch
                            </button>
                            <button 
                              className={attribModel === "decay" ? "active" : ""}
                              onClick={() => setAttribModel("decay")}
                            >
                              Time Decay
                            </button>
                          </div>
                        </div>

                        <div className="mock-attrib-table">
                          <div className="mock-table-row header">
                            <span>Content Resource</span>
                            <span>Platform</span>
                            <span>Attributed Rev</span>
                          </div>
                          
                          <div className="mock-table-row">
                            <span className="font-bold">YT: Scaling to $10M Blueprint</span>
                            <span className="platform yt">YouTube</span>
                            <span className="rev-num">
                              {attribModel === "first" ? "$14,500.00" : attribModel === "last" ? "$8,200.00" : "$11,400.00"}
                            </span>
                          </div>

                          <div className="mock-table-row">
                            <span className="font-bold">IG Reel: The secret system</span>
                            <span className="platform ig">Instagram</span>
                            <span className="rev-num">
                              {attribModel === "first" ? "$4,200.00" : attribModel === "last" ? "$9,500.00" : "$6,800.00"}
                            </span>
                          </div>

                          <div className="mock-table-row">
                            <span className="font-bold">Tweet: Why I left corporate</span>
                            <span className="platform twitter">Twitter</span>
                            <span className="rev-num">
                              {attribModel === "first" ? "$1,800.00" : attribModel === "last" ? "$2,800.00" : "$2,300.00"}
                            </span>
                          </div>
                        </div>

                        <div className="mock-tip">
                          💡 <strong>Pro Tip:</strong> Compare First Touch (proves hook validation) vs Time Decay (proves conversion loyalty) to optimize paid vs organic scale.
                        </div>
                      </div>
                    )}

                    {/* 2. CUSTOMER JOURNEY */}
                    {activeTab === "journey" && (
                      <div className="mock-journey">
                        <h3>Visitor Stitching Graph</h3>
                        <div className="mock-journey-graph">
                          <div className="journey-node start">
                            <div className="node-icon yt">YT</div>
                            <div className="node-text">
                              <strong>YouTube Click</strong>
                              <span>Fingerprint ID: fp_81a7d</span>
                            </div>
                          </div>
                          <div className="journey-arrow">→</div>
                          <div className="journey-node middle">
                            <div className="node-icon ig">IG</div>
                            <div className="node-text">
                              <strong>Instagram DM Hook</strong>
                              <span>Handle: @alex_dev</span>
                            </div>
                          </div>
                          <div className="journey-arrow">→</div>
                          <div className="journey-node end">
                            <div className="node-icon stripe">S$</div>
                            <div className="node-text">
                              <strong>Stripe Purchase</strong>
                              <span>Email: alex@gmail.com</span>
                            </div>
                          </div>
                        </div>
                        <div className="journey-stitch-info">
                          🛡️ **Identity Resolution Status**: 3 Identities successfully stitched. Canonical customer profile created.
                        </div>
                      </div>
                    )}

                    {/* 3. INSTAGRAM DM */}
                    {activeTab === "insta" && (
                      <div className="mock-insta">
                        <h3>Instagram Auto-DM Simulation</h3>
                        <div className="mock-chat">
                          <div className="chat-bubble user">
                            Send me the growth blueprint!
                          </div>
                          <div className="chat-bubble bot">
                            Boom! 🚀 Here is your customized, tracked copy of our $10M Blueprint. Enjoy: 
                            <span className="mock-chat-link">track1on1.io/l/mybrand/blueprint-ig</span>
                          </div>
                          <div className="chat-log">
                            ⚡ <strong>System Log:</strong> User identified • DMSent event recorded in ClickHouse.
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 4. YOUTUBE TIMESTAMPS */}
                    {activeTab === "yt" && (
                      <div className="mock-yt">
                        <h3>Revenue Mapped to Video Timeline</h3>
                        <p className="subtitle">Identify exactly which moments are converting viewers into buyers.</p>
                        
                        <div className="mock-video-player">
                          <div className="mock-video-overlay">
                            <span className="play-icon">▶</span>
                            <span>YouTube Video Heatmap: &quot;How We Scaled from $0 to $1M&quot;</span>
                          </div>
                          <div className="mock-video-progress">
                            <div className="mock-video-bar" />
                            <div className="mock-video-hotspots">
                              <div className="hotspot" style={{ left: "20%", height: "40px" }} title="$1,200 Revenue" />
                              <div className="hotspot active" style={{ left: "45%", height: "75px" }} title="$18,500 Revenue (VSL Pitch)" />
                              <div className="hotspot" style={{ left: "70%", height: "30px" }} title="$800 Revenue" />
                            </div>
                          </div>
                        </div>

                        <div className="mock-yt-stats">
                          <div className="stat-card">
                            <span className="label">Best Moment</span>
                            <span className="value">04:32 (VSL Pitch)</span>
                          </div>
                          <div className="stat-card">
                            <span className="label">Revenue at Pitch</span>
                            <span className="value text-green-600">$18,500.00</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 5. CONTENT CRM */}
                    {activeTab === "crm" && (
                      <div className="mock-crm">
                        <h3>Content CRM &amp; Audience List</h3>
                        
                        <div className="mock-crm-split">
                          <div className="crm-list">
                            <div 
                              className={`crm-list-item ${activeCRMUser === "brian" ? "active" : ""}`}
                              onClick={() => setActiveCRMUser("brian")}
                            >
                              <strong>Brian Growth</strong>
                              <span>$2,500 LTV • 4 sessions</span>
                            </div>
                            <div 
                              className={`crm-list-item ${activeCRMUser === "sarah" ? "active" : ""}`}
                              onClick={() => setActiveCRMUser("sarah")}
                            >
                              <strong>Sarah Miller</strong>
                              <span>$1,400 LTV • 2 sessions</span>
                            </div>
                          </div>
                          
                          <div className="crm-details glass-card">
                            {activeCRMUser === "brian" ? (
                              <>
                                <h4>Brian Growth</h4>
                                <p className="crm-field"><strong>Email:</strong> brian@consulting.co</p>
                                <p className="crm-field"><strong>LTV:</strong> $2,500.00</p>
                                <hr />
                                <span className="timeline-title">Content Consumed:</span>
                                <ul className="timeline-items">
                                  <li>🎬 YT Video (First Touch) - 04:12 click</li>
                                  <li>💬 IG DM (Keyword GROWTH)</li>
                                  <li>💳 stripe: purchase-complete ($2,500)</li>
                                </ul>
                              </>
                            ) : (
                              <>
                                <h4>Sarah Miller</h4>
                                <p className="crm-field"><strong>Email:</strong> sarah.m@techops.io</p>
                                <p className="crm-field"><strong>LTV:</strong> $1,400.00</p>
                                <hr />
                                <span className="timeline-title">Content Consumed:</span>
                                <ul className="timeline-items">
                                  <li>🐦 Twitter Post (First Touch) - Bio link</li>
                                  <li>💳 stripe: purchase-complete ($1,400)</li>
                                </ul>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 6. CONTENT VALUE SCORING */}
                    {activeTab === "score" && (
                      <div className="mock-score">
                        <h3>Content Performance Leaderboard</h3>
                        <div className="score-rows">
                          <div className="score-row">
                            <span className="rank">#1</span>
                            <span className="title">YouTube: Scaling Masterclass</span>
                            <span className="grade premium">A+</span>
                            <span className="score">Revenue Score: 98/100</span>
                          </div>
                          <div className="score-row">
                            <span className="rank">#2</span>
                            <span className="title">Instagram: 3 Automation Hooks</span>
                            <span className="grade premium">A</span>
                            <span className="score">Revenue Score: 91/100</span>
                          </div>
                          <div className="score-row">
                            <span className="rank">#3</span>
                            <span className="title">Tweet: Scale your engineering team</span>
                            <span className="grade average">B</span>
                            <span className="score">Revenue Score: 74/100</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 7. REDDIT REVENUE */}
                    {activeTab === "reddit" && (
                      <div className="mock-reddit">
                        <h3>Reddit Community Revenue Stats</h3>
                        <div className="mock-reddit-table">
                          <div className="mock-table-row header">
                            <span>Subreddit</span>
                            <span>Clicks</span>
                            <span>Conversions</span>
                            <span>Revenue</span>
                          </div>
                          <div className="mock-table-row">
                            <span className="community">r/solopreneur</span>
                            <span>1,420</span>
                            <span>12</span>
                            <span className="text-green-600 font-bold">$3,600.00</span>
                          </div>
                          <div className="mock-table-row">
                            <span className="community">r/saas</span>
                            <span>840</span>
                            <span>8</span>
                            <span className="text-green-600 font-bold">$2,400.00</span>
                          </div>
                          <div className="mock-table-row">
                            <span className="community">r/startups</span>
                            <span>310</span>
                            <span>1</span>
                            <span className="text-green-600 font-bold">$400.00</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 8. X (TWITTER) DM FLOWS */}
                    {activeTab === "twitter" && (
                      <div className="mock-twitter">
                        <h3>X Auto-DM Automation</h3>
                        <div className="twitter-post glass-card">
                          <div className="post-header">
                            <div className="post-avatar" />
                            <div>
                              <strong>My Brand</strong>
                              <span>@mybrand_growth</span>
                            </div>
                          </div>
                          <p className="post-content">
                            I just automated $50k in pipeline with this 3-step comment sequence. 
                            Comment &quot;SYSTEM&quot; and I will auto-DM you the template instantly. 👇
                          </p>
                          <div className="post-status">
                            ⚡ Auto-DM system active: Commenting &quot;SYSTEM&quot; triggers tracked DM link.
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 9. LINKEDIN AUTO-DMS */}
                    {activeTab === "linkedin" && (
                      <div className="mock-linkedin">
                        <h3>LinkedIn Lead Capture Workflow</h3>
                        <div className="linkedin-ui">
                          <div className="mock-comment">
                            <div className="comment-avatar" />
                            <div className="comment-content">
                              <strong>Mark Davis</strong> • 1st
                              <p>Commented &quot;LEAD&quot; on your post</p>
                            </div>
                          </div>
                          <div className="linkedin-arrow">▼</div>
                          <div className="linkedin-action glass-card">
                            <strong>System Action:</strong> Direct Message sent with tracking token:
                            <div className="linkedin-link">track1on1.io/l/linkedin/post-42?lead=mark_davis</div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 10. SMART EXIT INTENT */}
                    {activeTab === "exit" && (
                      <div className="mock-exit">
                        <h3>Dynamic Exit Overlays</h3>
                        <p className="subtitle">Change your message based on customer engagement before they bounce.</p>
                        
                        <div className="exit-toggle-tabs">
                          <button 
                            className={exitBehavior === "bounce" ? "active" : ""}
                            onClick={() => setExitBehavior("bounce")}
                          >
                            Bounced Early (&lt;2 mins)
                          </button>
                          <button 
                            className={exitBehavior === "engaged" ? "active" : ""}
                            onClick={() => setExitBehavior("engaged")}
                          >
                            VSL Finisher (Watched 80%+)
                          </button>
                        </div>

                        <div className="exit-preview-area glass-card">
                          {exitBehavior === "bounce" ? (
                            <div className="exit-modal early-bounce">
                              <h4>Wait! Grab the Free PDF Guide</h4>
                              <p>You haven&apos;t seen the full breakdown. Enter your email to receive our offline framework.</p>
                              <div className="mock-form-row">
                                <input type="email" placeholder="email@address.com" disabled />
                                <button className="modal-btn">Send PDF</button>
                              </div>
                            </div>
                          ) : (
                            <div className="exit-modal engaged">
                              <h4>Get 20% Off Your Setup</h4>
                              <p>Since you completed our training, use code <strong>MASTER20</strong> at checkout for a special setup discount.</p>
                              <button className="modal-btn discount">Apply Discount</button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 11. COMPETITOR RESEARCH */}
                    {activeTab === "spy" && (
                      <div className="mock-spy">
                        <h3>Reverse Engineer Competitor Performance</h3>
                        
                        <div className="spy-form">
                          <input 
                            type="text" 
                            placeholder="Enter username (e.g. @alexhormozi)" 
                            value={competitorInput}
                            onChange={(e) => setCompetitorInput(e.target.value)}
                          />
                          <button onClick={runCompetitorAnalysis} disabled={isAnalyzing}>
                            {isAnalyzing ? "Analyzing..." : "Analyze"}
                          </button>
                        </div>

                        {competitorResult && (
                          <div className="spy-result glass-card">
                            <div className="result-header">
                              <h4>{competitorResult.handle} Analysis</h4>
                              <span className="score-badge">{competitorResult.score} Engagement</span>
                            </div>
                            <div className="result-grid">
                              <div>
                                <strong>Top Hook Structure:</strong>
                                <p className="highlight-p">{competitorResult.topHook}</p>
                              </div>
                              <div>
                                <strong>Estimated Value:</strong>
                                <p className="highlight-p">{competitorResult.estRevenue}</p>
                              </div>
                            </div>
                            <div className="blueprint-box">
                              <strong>Content Blueprint:</strong>
                              <p>{competitorResult.blueprint}</p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

            </div>
          </div>

        </div>

      </div>
    </section>
  );
}
