
SEVERITY_FALLBACK = {
    "critical": 95,
    "high": 80,
    "medium": 55,
    "low": 25,
    "info": 10,
    "informational": 10,
}


def get_cvss_component(cvss_score: float | None, severity: str) -> dict:
    """
    Return a normalized CVSS component.

    If CVSS is unavailable, use a severity-based estimate.
    The source field makes the distinction explicit.
    """

    if cvss_score is not None:
        if not 0 <= cvss_score <= 10:
            raise ValueError("CVSS score must be between 0 and 10")

        return {
            "score": cvss_score * 10,
            "source": "cvss"
        }

    severity_key = (severity or "").lower()
    estimated_score = SEVERITY_FALLBACK.get(severity_key)

    if estimated_score is None:
        raise ValueError("Cannot estimate score for unknown severity")

    return {
        "score": estimated_score,
        "source": "severity_estimate"
    }


def calculate_risk_score(
    cvss_score: float | None,
    severity: str,
    exploitability_score: float,
    asset_criticality_score: float,
    exposure_score: float
) -> dict:
    """
    Calculate a contextual risk score from 0 to 100.
    All contextual inputs must already be normalized to 0–100.
    """

    contextual_scores = {
        "exploitability": exploitability_score,
        "asset_criticality": asset_criticality_score,
        "exposure": exposure_score
    }

    for name, score in contextual_scores.items():
        if not 0 <= score <= 100:
            raise ValueError(f"{name} score must be between 0 and 100")

    cvss_component = get_cvss_component(cvss_score, severity)

    risk_score = (
        0.40 * cvss_component["score"]
        + 0.20 * exploitability_score
        + 0.20 * asset_criticality_score
        + 0.20 * exposure_score
    )

    risk_score = round(risk_score, 2)

    if risk_score >= 80:
        risk_level = "critical"
    elif risk_score >= 60:
        risk_level = "high"
    elif risk_score >= 30:
        risk_level = "medium"
    else:
        risk_level = "low"

    return {
        "risk_score": risk_score,
        "risk_level": risk_level,
        "cvss_component_score": cvss_component["score"],
        "cvss_component_source": cvss_component["source"]
    }

