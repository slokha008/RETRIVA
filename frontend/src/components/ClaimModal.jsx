import { useState } from "react";
import { X, ShieldCheck, Loader2, CheckCircle2 } from "lucide-react";
import { submitMatchClaim } from "../lib/api";

export default function ClaimModal({ match, onClose, onClaimed }) {
  const [claimantName, setClaimantName] = useState("");
  const [claimantContact, setClaimantContact] = useState("");
  const [ownershipProof, setOwnershipProof] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (!match) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!claimantContact.trim() || !ownershipProof.trim()) {
      setError("Please provide your contact details and specific proof of ownership.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await submitMatchClaim(match.id, {
        claimant_name: claimantName.trim() || "Community Member",
        claimant_contact: claimantContact.trim(),
        ownership_proof: ownershipProof.trim(),
      });
      setDone(true);
      if (onClaimed) await onClaimed();
    } catch (err) {
      setError(err.message || "Could not submit verification claim.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="claim-modal-title">
      <div className="modal-card modal-card-sm">
        <div className="modal-header">
          <div>
            <span className="eyebrow">OWNERSHIP VERIFICATION</span>
            <h3 id="claim-modal-title">Verify & claim match</h3>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close modal">
            <X size={20} />
          </button>
        </div>

        {done ? (
          <div className="report-success">
            <div className="success-badge">
              <CheckCircle2 size={28} />
            </div>
            <h4>Verification request recorded</h4>
            <p>
              Your ownership proof for <strong>{match.found_report?.item_name}</strong> has been logged and the match status is now marked for claim review.
            </p>
            <div className="modal-actions">
              <button type="button" className="primary-button" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form className="report-form" onSubmit={handleSubmit}>
            <div className="claim-summary">
              <div>
                <small>LOST REPORT</small>
                <strong>{match.lost_report?.item_name}</strong>
              </div>
              <span className="claim-score">{Math.round(match.match_score)}% match</span>
              <div>
                <small>FOUND REPORT</small>
                <strong>{match.found_report?.item_name}</strong>
              </div>
            </div>

            {error && <div className="form-error">{error}</div>}

            <label className="field">
              <span>Your name</span>
              <input
                type="text"
                value={claimantName}
                onChange={(e) => setClaimantName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
              />
            </label>

            <label className="field">
              <span>Email or phone for handover *</span>
              <input
                type="text"
                required
                value={claimantContact}
                onChange={(e) => setClaimantContact(e.target.value)}
                placeholder="e.g. aarav@example.com or +91 98..."
              />
            </label>

            <label className="field">
              <span>Unique proof of ownership *</span>
              <textarea
                rows={3}
                required
                value={ownershipProof}
                onChange={(e) => setOwnershipProof(e.target.value)}
                placeholder="Describe hidden contents, serial numbers, lockscreen wallpaper, keyring details, or unique marks..."
              />
            </label>

            <div className="modal-actions">
              <button type="button" className="ghost-button" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="primary-button" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Submitting...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={16} /> Submit verification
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
