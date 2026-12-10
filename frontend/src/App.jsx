import { useCallback, useEffect, useState } from "react";
import {
  Search, ArrowRight, MapPin, ShieldCheck, Heart,
  PackageSearch, ScanSearch, Globe2, Menu, X,
  ArrowUpRight, Sparkles, CheckCircle2, RefreshCw,
  Tag, Clock, AlertCircle, Check, Ban, Layers
} from "lucide-react";
import {
  checkBackendHealth,
  getMatches,
  getNetworkActivity,
  getReports,
  recomputeMatches,
  updateMatchStatus,
  updateReportStatus,
} from "./lib/api";
import ReportModal from "./components/ReportModal";
import ClaimModal from "./components/ClaimModal";
import "./App.css";

const steps = [
  { number: "01", icon: <PackageSearch />, title: "Report a belonging", text: "Share what you've lost or found. Add details, category, brand, color and last-known location." },
  { number: "02", icon: <ScanSearch />, title: "Discover a match", text: "RETRIVA scores item names, descriptions, attributes and proximity to surface real matches." },
  { number: "03", icon: <Heart />, title: "Find your way back", text: "Verify ownership securely and coordinate a safe recovery." },
];

const CATEGORIES = ["All items", "Bags", "Electronics", "Accessories", "Documents", "Keys", "Other"];

const CATEGORY_ICONS = {
  Bags: "🎒",
  Electronics: "📱",
  Accessories: "👓",
  Documents: "🪪",
  Keys: "🔑",
  Other: "📦",
};

function formatRelativeTime(isoString) {
  if (!isoString) return "Recently";
  const then = new Date(isoString).getTime();
  if (Number.isNaN(then)) return "Recently";
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatLocation(report) {
  if (!report) return "Location not specified";
  const parts = [report.location_name, report.city].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  if (report.latitude != null && report.longitude != null) {
    return `${Number(report.latitude).toFixed(3)}, ${Number(report.longitude).toFixed(3)}`;
  }
  return "Location not specified";
}

function App() {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("All items");
  const [reportTypeFilter, setReportTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("open");

  const [reports, setReports] = useState([]);
  const [loadingReports, setLoadingReports] = useState(true);
  const [reportsError, setReportsError] = useState("");

  const [matches, setMatches] = useState([]);
  const [loadingMatches, setLoadingMatches] = useState(true);
  const [matchStatusFilter, setMatchStatusFilter] = useState("active");
  const [selectedReportId, setSelectedReportId] = useState("");
  const [scanningMatches, setScanningMatches] = useState(false);
  const [scanMessage, setScanMessage] = useState("");

  const [activity, setActivity] = useState({
    stats: { total_reports: 0, lost_open: 0, found_open: 0, recovered_count: 0, active_matches: 0 },
    recent_reports: [],
  });
  const [backendOnline, setBackendOnline] = useState(true);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportModalType, setReportModalType] = useState("found");
  const [claimMatch, setClaimMatch] = useState(null);

  const loadReports = useCallback(async () => {
    setLoadingReports(true);
    setReportsError("");
    try {
      const data = await getReports({
        reportType: reportTypeFilter,
        category: activeCategory,
        search: appliedSearch,
        status: statusFilter,
      });
      setReports(data.reports || []);
      setBackendOnline(true);
    } catch (err) {
      setReportsError(err.message || "Unable to load reports from backend.");
      setBackendOnline(false);
    } finally {
      setLoadingReports(false);
    }
  }, [reportTypeFilter, activeCategory, appliedSearch, statusFilter]);

  const loadMatches = useCallback(async () => {
    setLoadingMatches(true);
    try {
      const data = await getMatches({
        reportId: selectedReportId,
        status: "all",
      });
      const all = data.matches || [];
      setMatches(all);
    } catch {
      // Keep UI resilient; error already surfaced via backend status if down
    } finally {
      setLoadingMatches(false);
    }
  }, [selectedReportId]);

  const loadActivity = useCallback(async () => {
    try {
      const [health, act] = await Promise.all([
        checkBackendHealth(),
        getNetworkActivity(),
      ]);
      setBackendOnline(health.status === "healthy");
      setActivity({
        stats: act.stats || { total_reports: 0, lost_open: 0, found_open: 0, recovered_count: 0, active_matches: 0 },
        recent_reports: act.recent_reports || [],
      });
    } catch {
      setBackendOnline(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadReports(), loadMatches(), loadActivity()]);
  }, [loadReports, loadMatches, loadActivity]);

  useEffect(() => {
    let active = true;
    getReports({
      reportType: reportTypeFilter,
      category: activeCategory,
      search: appliedSearch,
      status: statusFilter,
    })
      .then((data) => {
        if (!active) return;
        setReports(data.reports || []);
        setReportsError("");
        setBackendOnline(true);
      })
      .catch((err) => {
        if (!active) return;
        setReportsError(err.message || "Unable to load reports from backend.");
        setBackendOnline(false);
      })
      .finally(() => {
        if (active) setLoadingReports(false);
      });
    return () => {
      active = false;
    };
  }, [reportTypeFilter, activeCategory, appliedSearch, statusFilter]);

  useEffect(() => {
    let active = true;
    getMatches({ reportId: selectedReportId, status: "all" })
      .then((data) => {
        if (!active) return;
        setMatches(data.matches || []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingMatches(false);
      });
    return () => {
      active = false;
    };
  }, [selectedReportId]);

  useEffect(() => {
    let active = true;
    Promise.all([checkBackendHealth(), getNetworkActivity()])
      .then(([health, act]) => {
        if (!active) return;
        setBackendOnline(health.status === "healthy");
        setActivity({
          stats: act.stats || { total_reports: 0, lost_open: 0, found_open: 0, recovered_count: 0, active_matches: 0 },
          recent_reports: act.recent_reports || [],
        });
      })
      .catch(() => {
        if (active) setBackendOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const openReportModal = (type = "found") => {
    setReportModalType(type);
    setReportModalOpen(true);
    setMobileOpen(false);
  };

  const goToSection = (id) => {
    setMobileOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setAppliedSearch(search.trim());
  };

  const handleClearFilters = () => {
    setSearch("");
    setAppliedSearch("");
    setActiveCategory("All items");
    setReportTypeFilter("all");
    setStatusFilter("open");
  };

  const handleRunAiScan = async () => {
    setScanningMatches(true);
    setScanMessage("");
    try {
      const res = await recomputeMatches();
      await refreshAll();
      setScanMessage(
        `Scanned ${res.lost_count} lost & ${res.found_count} found open reports (${res.matches_created} new, ${res.matches_updated} updated).`
      );
    } catch (err) {
      setScanMessage(err.message || "AI scan failed.");
    } finally {
      setScanningMatches(false);
    }
  };

  const handleMatchAction = async (matchId, nextStatus) => {
    try {
      await updateMatchStatus(matchId, nextStatus);
      await refreshAll();
    } catch (err) {
      setScanMessage(err.message || "Could not update match.");
    }
  };

  const handleMarkRecovered = async (reportId) => {
    try {
      await updateReportStatus(reportId, "recovered");
      await refreshAll();
    } catch (err) {
      setReportsError(err.message || "Could not update report status.");
    }
  };

  const handleInspectReportMatches = (reportId) => {
    setSelectedReportId(reportId);
    setMatchStatusFilter("all");
    goToSection("matches");
  };

  const visibleMatches = matches.filter((m) => {
    if (matchStatusFilter === "active") return m.status !== "rejected" && m.status !== "verified";
    if (matchStatusFilter === "verified") return m.status === "verified";
    return true;
  });

  const activeMatchCount = matches.filter((m) => m.status !== "rejected").length;
  const selectedReport = reports.find((r) => r.id === selectedReportId);

  return (
    <main>
      <header className="navbar">
        <a className="brand" href="#">
          <span className="brand-mark"><Globe2 size={23} /></span>
          <span>RETRIVA<small>UNIVERSAL RECOVERY NETWORK</small></span>
        </a>

        <nav className={mobileOpen ? "nav-links open" : "nav-links"}>
          <a href="#how" onClick={() => setMobileOpen(false)}>How it works</a>
          <a href="#explore" onClick={() => setMobileOpen(false)}>Explore items</a>
          <a href="#matches" onClick={() => setMobileOpen(false)} className="nav-match-link">
            Matches
            {activeMatchCount > 0 && <span className="nav-pill">{activeMatchCount}</span>}
          </a>
          <a href="#impact" onClick={() => setMobileOpen(false)}>Our impact</a>
          <button className="nav-report" onClick={() => openReportModal("found")}>
            Report an item <ArrowUpRight size={16} />
          </button>
        </nav>

        <button className="menu-button" onClick={() => setMobileOpen(!mobileOpen)} aria-label="Toggle menu">
          {mobileOpen ? <X /> : <Menu />}
        </button>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot"></span> A NEW WAY TO RECONNECT</div>
          <h1>Lost something?<br /><em>Let&apos;s bring it</em><br />back home.</h1>
          <p className="hero-description">
            A belonging is more than an object. It&apos;s a memory, a moment,
            a part of your everyday life. RETRIVA helps lost belongings
            find their way back to the people who matter.
          </p>

          <div className="hero-actions">
            <button className="primary-button" onClick={() => goToSection("explore")}>
              Explore reported items <ArrowRight size={18} />
            </button>
            <button className="secondary-button-link" onClick={() => openReportModal("lost")}>
              Report a lost item <ArrowUpRight size={17} />
            </button>
          </div>

          <div className="hero-trust">
            <span><ShieldCheck size={17} /> Privacy-first recovery</span>
            <span><Sparkles size={17} /> AI-assisted matching</span>
            <span><Globe2 size={17} /> Connected communities</span>
          </div>
        </div>

        <div className="hero-visual">
          <div className="hero-photo">
            <img src="https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=1000&auto=format&fit=crop&q=85" alt="Everyday backpack ready to be reunited with its owner" />
            <div className="photo-caption">
              <span className="caption-icon"><Heart size={17} /></span>
              <div><strong>Every belonging matters.</strong><small>Every journey deserves a way back.</small></div>
            </div>
          </div>
          <div className="floating-card">
            <span className="floating-icon"><CheckCircle2 size={20} /></span>
            <div>
              <strong>{activity.stats.total_reports} live {activity.stats.total_reports === 1 ? "report" : "reports"}</strong>
              <small>{backendOnline ? "Connected to Supabase network" : "Connecting to network..."}</small>
            </div>
          </div>
          <div className="hero-stamp">FIND<br />WHAT<br />MATTERS.</div>
        </div>

        <div className="hero-bottom-note">DESIGNED FOR THE JOURNEY BACK <span>✳</span> BUILT FOR EVERY BELONGING</div>
      </section>

      <section className="ticker">
        <span>LOST &amp; FOUND, REIMAGINED</span><span>✳</span>
        <span>ONE CONNECTED NETWORK</span><span>✳</span>
        <span>AI-ASSISTED RECOVERY</span><span>✳</span>
        <span>EVERY BELONGING MATTERS</span>
      </section>

      <section className="explore-section" id="explore">
        <div className="section-heading">
          <div>
            <div className="eyebrow">THE RECOVERY NETWORK</div>
            <h2>Somewhere out there,<br /><em>it&apos;s waiting to be found.</em></h2>
          </div>
          <p>Search lost and found reports across the network. Filter by category, status, or keywords to locate a belonging.</p>
        </div>

        <form className="search-panel" onSubmit={handleSearchSubmit}>
          <Search size={21} />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              if (e.target.value === "") setAppliedSearch("");
            }}
            placeholder="Search by item name, brand, color, or location (e.g. 'black backpack', 'university')..."
          />
          {search && (
            <button
              type="button"
              className="search-clear"
              onClick={() => {
                setSearch("");
                setAppliedSearch("");
              }}
            >
              Clear
            </button>
          )}
          <button type="submit">Search <ArrowRight size={17} /></button>
        </form>

        <div className="filter-row">
          <div className="filters">
            {[
              { id: "all", label: "All reports" },
              { id: "found", label: "Found items" },
              { id: "lost", label: "Lost items" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setReportTypeFilter(t.id)}
                className={reportTypeFilter === t.id ? "filter active type-pill" : "filter type-pill"}
              >
                {t.label}
              </button>
            ))}

            <span className="filter-divider" />

            {CATEGORIES.map((category) => (
              <button
                key={category}
                onClick={() => setActiveCategory(category)}
                className={activeCategory === category ? "filter active" : "filter"}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="filter-meta">
            <button
              type="button"
              className={statusFilter === "recovered" ? "filter active" : "filter"}
              onClick={() => setStatusFilter(statusFilter === "open" ? "recovered" : "open")}
            >
              {statusFilter === "open" ? "Showing: Open" : "Showing: Recovered"}
            </button>
            <span className="network-label">
              <span className={backendOnline ? "live-dot" : "live-dot offline"}></span>
              {reports.length} {reports.length === 1 ? "ITEM" : "ITEMS"}
            </span>
          </div>
        </div>

        {reportsError && (
          <div className="status-banner error">
            <AlertCircle size={17} />
            <span>{reportsError}</span>
            <button type="button" onClick={loadReports}>Retry</button>
          </div>
        )}

        {loadingReports ? (
          <div className="items-grid">
            {[1, 2, 3].map((n) => (
              <div key={n} className="item-card skeleton">
                <div className="skeleton-line short" />
                <div className="skeleton-line title" />
                <div className="skeleton-line" />
                <div className="skeleton-line short" />
              </div>
            ))}
          </div>
        ) : reports.length === 0 ? (
          <div className="empty-explore">
            <div className="empty-icon"><PackageSearch size={32} /></div>
            <h3>No matching reports found.</h3>
            <p>
              {appliedSearch || activeCategory !== "All items" || reportTypeFilter !== "all" || statusFilter !== "open"
                ? "Try clearing your search or switching filters, or submit a new report so the network can watch for it."
                : "Our recovery network is ready for its first community reports."}
            </p>
            <div className="empty-actions">
              {(appliedSearch || activeCategory !== "All items" || reportTypeFilter !== "all" || statusFilter !== "open") && (
                <button className="ghost-button" onClick={handleClearFilters}>Reset filters</button>
              )}
              <button className="text-button" onClick={() => openReportModal("lost")}>
                Report a lost or found item <ArrowRight size={17} />
              </button>
            </div>
          </div>
        ) : (
          <div className="items-grid">
            {reports.map((item) => (
              <article className="item-card" key={item.id}>
                <div className="item-card-top">
                  <div className="badge-group">
                    <span className={`type-badge ${item.report_type}`}>
                      {item.report_type === "lost" ? "LOST" : "FOUND"}
                    </span>
                    {item.status === "recovered" && (
                      <span className="type-badge recovered">RECOVERED</span>
                    )}
                  </div>
                  <span className="item-time">
                    <Clock size={12} /> {formatRelativeTime(item.created_at)}
                  </span>
                </div>

                <div className="item-title-row">
                  <span className="item-emoji" aria-hidden="true">
                    {CATEGORY_ICONS[item.category] || "📦"}
                  </span>
                  <div>
                    <h3>{item.item_name}</h3>
                    <span className="item-category"><Tag size={12} /> {item.category || "Other"}</span>
                  </div>
                </div>

                {(item.brand || item.color) && (
                  <div className="item-attrs">
                    {item.brand && <span>Brand: <strong>{item.brand}</strong></span>}
                    {item.color && <span>Color: <strong>{item.color}</strong></span>}
                  </div>
                )}

                <p className="item-desc">
                  {item.description || "No additional description provided."}
                </p>

                <div className="item-location">
                  <MapPin size={14} />
                  <span>{formatLocation(item)}</span>
                </div>

                <div className="item-card-actions">
                  <button
                    type="button"
                    className="card-link-btn"
                    onClick={() => handleInspectReportMatches(item.id)}
                  >
                    <Sparkles size={14} /> Check matches
                  </button>
                  {item.status === "open" && (
                    <button
                      type="button"
                      className="card-subtle-btn"
                      onClick={() => handleMarkRecovered(item.id)}
                    >
                      <Check size={14} /> Mark recovered
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="matches-section" id="matches">
        <div className="section-heading">
          <div>
            <div className="eyebrow"><Sparkles size={13} /> AI-ASSISTED MATCHING</div>
            <h2>Potential matches,<br /><em>ranked by real signals.</em></h2>
          </div>
          <div className="matches-heading-actions">
            <p>
              RETRIVA compares item names, descriptions, categories, brands, colors and geographic proximity to pair lost and found reports.
            </p>
            <button
              type="button"
              className="primary-button"
              onClick={handleRunAiScan}
              disabled={scanningMatches}
            >
              <RefreshCw size={16} className={scanningMatches ? "spin" : ""} />
              {scanningMatches ? "Scanning network..." : "Run AI match scan"}
            </button>
          </div>
        </div>

        <div className="filter-row matches-toolbar">
          <div className="filters">
            {[
              { id: "active", label: "Suggested & pending" },
              { id: "verified", label: "Verified reunions" },
              { id: "all", label: "All matches" },
            ].map((tab) => (
              <button
                key={tab.id}
                className={matchStatusFilter === tab.id ? "filter active" : "filter"}
                onClick={() => setMatchStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}

            {selectedReportId && (
              <button
                type="button"
                className="filter active filter-clear-pill"
                onClick={() => setSelectedReportId("")}
              >
                Filtered: {selectedReport?.item_name || "Selected item"} <X size={12} />
              </button>
            )}
          </div>

          <span className="network-label">
            <Layers size={13} /> {visibleMatches.length} {visibleMatches.length === 1 ? "MATCH" : "MATCHES"}
          </span>
        </div>

        {scanMessage && (
          <div className="status-banner info">
            <Sparkles size={16} />
            <span>{scanMessage}</span>
          </div>
        )}

        {loadingMatches ? (
          <div className="empty-explore">
            <div className="empty-icon"><ScanSearch size={30} /></div>
            <h3>Loading AI matches...</h3>
          </div>
        ) : visibleMatches.length === 0 ? (
          <div className="empty-explore">
            <div className="empty-icon"><ScanSearch size={32} /></div>
            <h3>No potential matches in this view yet.</h3>
            <p>
              Matches appear automatically whenever a lost report and a found report share item, category, attribute, or location signals.
            </p>
            <div className="empty-actions">
              <button className="ghost-button" onClick={handleRunAiScan} disabled={scanningMatches}>
                Run AI match scan
              </button>
              <button className="text-button" onClick={() => openReportModal("lost")}>
                Report a lost item to test matching <ArrowRight size={17} />
              </button>
            </div>
          </div>
        ) : (
          <div className="matches-grid">
            {visibleMatches.map((match) => {
              const attrs = match.match_attributes || {};
              const score = Math.round(Number(match.match_score || 0));
              const tierClass = score >= 70 ? "strong" : score >= 50 ? "good" : "possible";

              return (
                <article className="match-card" key={match.id}>
                  <div className="match-card-header">
                    <div className="match-score-group">
                      <span className={`score-pill ${tierClass}`}>
                        <Sparkles size={13} /> {score}% · {attrs.confidence_tier || "Match"}
                      </span>
                      <span className={`match-status-pill ${match.status}`}>
                        {match.status === "accepted"
                          ? "Claim submitted"
                          : match.status === "verified"
                          ? "Verified reunion"
                          : match.status === "rejected"
                          ? "Dismissed"
                          : "Suggested match"}
                      </span>
                    </div>
                    {attrs.distance_km != null && (
                      <span className="distance-pill">
                        <MapPin size={12} /> ~{attrs.distance_km} km apart
                      </span>
                    )}
                  </div>

                  <div className="match-pair">
                    <div className="match-side lost">
                      <span className="side-label">LOST REPORT</span>
                      <h4>{match.lost_report?.item_name}</h4>
                      <p>{match.lost_report?.description || "No description"}</p>
                      <div className="side-meta">
                        <span>{match.lost_report?.category || "Other"}</span>
                        {match.lost_report?.brand && <span>· {match.lost_report.brand}</span>}
                        {match.lost_report?.color && <span>· {match.lost_report.color}</span>}
                      </div>
                      <div className="side-loc">
                        <MapPin size={12} /> {formatLocation(match.lost_report)}
                      </div>
                    </div>

                    <div className="match-connector" aria-hidden="true">↔</div>

                    <div className="match-side found">
                      <span className="side-label">FOUND REPORT</span>
                      <h4>{match.found_report?.item_name}</h4>
                      <p>{match.found_report?.description || "No description"}</p>
                      <div className="side-meta">
                        <span>{match.found_report?.category || "Other"}</span>
                        {match.found_report?.brand && <span>· {match.found_report.brand}</span>}
                        {match.found_report?.color && <span>· {match.found_report.color}</span>}
                      </div>
                      <div className="side-loc">
                        <MapPin size={12} /> {formatLocation(match.found_report)}
                      </div>
                    </div>
                  </div>

                  <div className="match-explanation">
                    <strong>AI Rationale:</strong> {match.match_explanation}
                  </div>

                  <div className="score-breakdown">
                    <span>Name {attrs.name_score ?? 0}/30</span>
                    <span>Details {attrs.description_score ?? 0}/25</span>
                    <span>Category {attrs.category_score ?? 0}/15</span>
                    <span>Brand &amp; Color {(Number(attrs.brand_score || 0) + Number(attrs.color_score || 0)).toFixed(1)}/15</span>
                    <span>Location {attrs.location_score ?? 0}/15</span>
                  </div>

                  {match.status !== "verified" && match.status !== "rejected" && (
                    <div className="match-actions">
                      <button
                        type="button"
                        className="primary-button btn-compact"
                        onClick={() => setClaimMatch(match)}
                      >
                        <ShieldCheck size={15} /> Verify &amp; claim
                      </button>
                      <button
                        type="button"
                        className="ghost-button btn-compact"
                        onClick={() => handleMatchAction(match.id, "verified")}
                      >
                        <Check size={15} /> Confirm reunion
                      </button>
                      <button
                        type="button"
                        className="card-subtle-btn"
                        onClick={() => handleMatchAction(match.id, "rejected")}
                      >
                        <Ban size={14} /> Dismiss
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="how-section" id="how">
        <div className="how-intro">
          <div className="eyebrow">A LITTLE LESS LOST</div>
          <h2>Three steps.<br /><em>One way home.</em></h2>
          <p>Technology should bring people closer. We make finding a lost belonging feel simple, secure and human.</p>
        </div>
        <div className="steps">
          {steps.map((step) => (
            <article className="step-card" key={step.number}>
              <div className="step-top"><span>{step.number}</span><span className="step-icon">{step.icon}</span></div>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
              <div className="step-line"></div>
            </article>
          ))}
        </div>
      </section>

      <section className="report-section" id="report">
        <div className="report-content">
          <div className="eyebrow">BE PART OF THE NETWORK</div>
          <h2>Someone could be<br /><em>looking for it.</em></h2>
          <p>Lost an essential or found something along your way? Submit a report and let RETRIVA&apos;s matching engine connect the dots.</p>
          <div className="report-cta-buttons">
            <button className="primary-button" onClick={() => openReportModal("found")}>
              Report a found item <ArrowRight size={18} />
            </button>
            <button className="secondary-light-button" onClick={() => openReportModal("lost")}>
              Report a lost item <ArrowUpRight size={18} />
            </button>
          </div>
        </div>
        <div className="report-decoration"><Globe2 size={160} strokeWidth={0.65} /><span>EVERY BELONGING HAS A WAY BACK HOME.</span></div>
      </section>

      <section className="impact-section" id="impact">
        <div className="section-heading">
          <div><div className="eyebrow">THE NETWORK IN MOTION</div><h2>Every report is a<br /><em>chance to reconnect.</em></h2></div>
          <p>Real-time activity directly from the RETRIVA database across reported lost items, found belongings and AI matches.</p>
        </div>

        <div className="stats-strip">
          <div className="stat-box">
            <strong>{activity.stats.found_open}</strong>
            <span>Open found items</span>
          </div>
          <div className="stat-box">
            <strong>{activity.stats.lost_open}</strong>
            <span>Open lost items</span>
          </div>
          <div className="stat-box">
            <strong>{activity.stats.active_matches}</strong>
            <span>Potential AI matches</span>
          </div>
          <div className="stat-box">
            <strong>{activity.stats.recovered_count}</strong>
            <span>Reunited belongings</span>
          </div>
        </div>

        <div className="activity-list">
          {activity.recent_reports.length === 0 ? (
            <div className="activity-row">
              <span className="activity-emoji">🌐</span>
              <div className="activity-info">
                <strong>Network ready for community activity</strong>
                <small><MapPin size={13} /> Live feed updates automatically as reports arrive</small>
              </div>
              <span className="activity-time">Live</span>
            </div>
          ) : (
            activity.recent_reports.map((rep) => (
              <div className="activity-row" key={rep.id}>
                <span className="activity-emoji">{CATEGORY_ICONS[rep.category] || "📦"}</span>
                <div className="activity-info">
                  <strong>
                    {rep.item_name} — {rep.status === "recovered" ? "Reunited" : `Reported ${rep.report_type}`}
                  </strong>
                  <small><MapPin size={13} /> {formatLocation(rep)}</small>
                </div>
                <span className="activity-time">{formatRelativeTime(rep.created_at)}</span>
              </div>
            ))
          )}
        </div>
        <p className="activity-disclaimer">
          {backendOnline ? "Live Supabase network feed — synced with RETRIVA AI." : "Backend connection unavailable — start the FastAPI server to sync live activity."}
        </p>
      </section>

      <footer className="footer">
        <a className="brand footer-brand" href="#"><span className="brand-mark"><Globe2 size={23} /></span><span>RETRIVA<small>UNIVERSAL RECOVERY NETWORK</small></span></a>
        <p>Every belonging has a way back home.</p>
        <span>© 2026 RETRIVA. Built for a world that cares.</span>
      </footer>

      {reportModalOpen && (
        <ReportModal
          key={`${reportModalType}-${reportModalOpen}`}
          initialType={reportModalType}
          onClose={() => setReportModalOpen(false)}
          onSubmitted={refreshAll}
          onViewMatches={handleInspectReportMatches}
        />
      )}

      {claimMatch && (
        <ClaimModal
          key={claimMatch.id}
          match={claimMatch}
          onClose={() => setClaimMatch(null)}
          onClaimed={refreshAll}
        />
      )}
    </main>
  );
}

export default App;
