import { useState } from "react";
import { X, MapPin, Sparkles, CheckCircle2, ArrowRight, LocateFixed, Loader2 } from "lucide-react";
import { createReport } from "../lib/api";

const CATEGORIES = ["Bags", "Electronics", "Accessories", "Documents", "Keys", "Other"];

const INITIAL_FORM = {
  report_type: "found",
  item_name: "",
  category: "Bags",
  brand: "",
  color: "",
  location_name: "",
  city: "",
  latitude: "",
  longitude: "",
  incident_date: "",
  description: "",
  contact_hint: "",
};

export default function ReportModal({ initialType = "found", onClose, onSubmitted, onViewMatches }) {
  const [form, setForm] = useState({ ...INITIAL_FORM, report_type: initialType });
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported in this browser. Please enter the area/city manually.");
      return;
    }
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(5),
          longitude: pos.coords.longitude.toFixed(5),
        }));
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError("Could not access browser location. You can still type the location name and city.");
      },
      { timeout: 6000 }
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.item_name.trim()) {
      setError("Please enter an item name.");
      return;
    }
    if (!form.location_name.trim() && !form.city.trim()) {
      setError("Please enter where the item was lost or found (area or city).");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const payload = {
        ...form,
        item_name: form.item_name.trim(),
        brand: form.brand.trim() || null,
        color: form.color.trim() || null,
        location_name: form.location_name.trim(),
        city: form.city.trim(),
        description: form.description.trim() || null,
        contact_hint: form.contact_hint.trim() || null,
        latitude: form.latitude !== "" ? Number(form.latitude) : null,
        longitude: form.longitude !== "" ? Number(form.longitude) : null,
        incident_date: form.incident_date || null,
      };

      const data = await createReport(payload);
      setResult(data);
      if (onSubmitted) {
        await onSubmitted(data);
      }
    } catch (err) {
      setError(err.message || "Failed to submit report.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <span className="eyebrow">RETRIVA RECOVERY NETWORK</span>
            <h3 id="report-modal-title">
              {result ? "Report published to the network" : "Report a belonging"}
            </h3>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close modal">
            <X size={20} />
          </button>
        </div>

        {result ? (
          <div className="report-success">
            <div className="success-badge">
              <CheckCircle2 size={28} />
            </div>
            <h4>
              {result.report?.item_name} ({result.report?.report_type === "lost" ? "Lost" : "Found"}) is now live.
            </h4>
            <p>
              Our AI-assisted matcher immediately scanned open {result.report?.report_type === "lost" ? "found" : "lost"} reports across the network.
            </p>

            {result.matches_found > 0 ? (
              <div className="match-alert">
                <Sparkles size={18} />
                <div>
                  <strong>{result.matches_found} potential {result.matches_found === 1 ? "match" : "matches"} detected!</strong>
                  <small>
                    Top confidence score: {Math.round(result.matches[0]?.match_score || 0)}% —{" "}
                    {result.matches[0]?.match_explanation}
                  </small>
                </div>
              </div>
            ) : (
              <div className="match-alert neutral">
                <Sparkles size={18} />
                <div>
                  <strong>No immediate match yet</strong>
                  <small>Your report is saved and will automatically match as soon as a corresponding report arrives.</small>
                </div>
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="ghost-button" onClick={() => setResult(null)}>
                Submit another report
              </button>
              {result.matches_found > 0 ? (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    onClose();
                    if (onViewMatches) onViewMatches(result.report?.id);
                  }}
                >
                  View potential matches <ArrowRight size={16} />
                </button>
              ) : (
                <button type="button" className="primary-button" onClick={onClose}>
                  Back to network <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>
        ) : (
          <form className="report-form" onSubmit={handleSubmit}>
            <div className="type-toggle" role="group" aria-label="Report type">
              <button
                type="button"
                className={form.report_type === "lost" ? "type-option active lost" : "type-option"}
                onClick={() => updateField("report_type", "lost")}
              >
                I lost something
              </button>
              <button
                type="button"
                className={form.report_type === "found" ? "type-option active found" : "type-option"}
                onClick={() => updateField("report_type", "found")}
              >
                I found something
              </button>
            </div>

            {error && <div className="form-error">{error}</div>}

            <div className="form-grid">
              <label className="field field-wide">
                <span>Item name *</span>
                <input
                  type="text"
                  required
                  value={form.item_name}
                  onChange={(e) => updateField("item_name", e.target.value)}
                  placeholder={form.report_type === "lost" ? "e.g. Black American Tourister Backpack" : "e.g. Silver iPhone 14 Pro"}
                />
              </label>

              <label className="field">
                <span>Category *</span>
                <select value={form.category} onChange={(e) => updateField("category", e.target.value)}>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Date {form.report_type === "lost" ? "lost" : "found"}</span>
                <input
                  type="date"
                  value={form.incident_date}
                  onChange={(e) => updateField("incident_date", e.target.value)}
                />
              </label>

              <label className="field">
                <span>Brand</span>
                <input
                  type="text"
                  value={form.brand}
                  onChange={(e) => updateField("brand", e.target.value)}
                  placeholder="e.g. Apple, American Tourister, Ray-Ban"
                />
              </label>

              <label className="field">
                <span>Color</span>
                <input
                  type="text"
                  value={form.color}
                  onChange={(e) => updateField("color", e.target.value)}
                  placeholder="e.g. Matte Black, Navy Blue"
                />
              </label>

              <label className="field">
                <span>Landmark / area *</span>
                <input
                  type="text"
                  value={form.location_name}
                  onChange={(e) => updateField("location_name", e.target.value)}
                  placeholder="e.g. Central Library, Metro Gate 2"
                />
              </label>

              <label className="field">
                <span>City</span>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => updateField("city", e.target.value)}
                  placeholder="e.g. Hyderabad, Bengaluru"
                />
              </label>
            </div>

            <div className="geo-row">
              <div className="geo-inputs">
                <label className="field">
                  <span>Latitude (optional)</span>
                  <input
                    type="number"
                    step="any"
                    value={form.latitude}
                    onChange={(e) => updateField("latitude", e.target.value)}
                    placeholder="17.3850"
                  />
                </label>
                <label className="field">
                  <span>Longitude (optional)</span>
                  <input
                    type="number"
                    step="any"
                    value={form.longitude}
                    onChange={(e) => updateField("longitude", e.target.value)}
                    placeholder="78.4860"
                  />
                </label>
              </div>
              <button type="button" className="geo-button" onClick={handleUseLocation} disabled={locating}>
                {locating ? <Loader2 size={15} className="spin" /> : <LocateFixed size={15} />}
                {locating ? "Locating..." : "Use my coordinates"}
              </button>
            </div>

            <label className="field">
              <span>Description & identifying details</span>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => updateField("description", e.target.value)}
                placeholder="Mention stickers, scratches, case color, nearby landmarks, or anything that helps AI matching..."
              />
            </label>

            <label className="field">
              <span>Private contact email or phone (never shown publicly)</span>
              <input
                type="text"
                value={form.contact_hint}
                onChange={(e) => updateField("contact_hint", e.target.value)}
                placeholder="Optional — used only to coordinate verified handover"
              />
            </label>

            <div className="modal-actions">
              <button type="button" className="ghost-button" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="primary-button" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Saving & scanning matches...
                  </>
                ) : (
                  <>
                    <MapPin size={16} /> Submit {form.report_type} report <ArrowRight size={16} />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
