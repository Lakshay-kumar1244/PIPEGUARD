
from typing import Any


DEFAULT_POLICY = {
    "critical": "block",
    "high": "block",
    "medium": "warn",
    "low": "allow"
}


def evaluate_finding(finding: Any, policy: dict | None = None) -> dict:
    """
    Evaluate one vulnerability against the configured security policy.
    """

    active_policy = policy or DEFAULT_POLICY

    risk_level = (
        finding.get("risk_level")
        if isinstance(finding, dict)
        else finding.risk_level
    )

    if not risk_level:
        return {
            "decision": "review",
            "reason": "Risk level is missing; manual review required."
        }

    risk_level = risk_level.lower()
    action = active_policy.get(risk_level)

    if action is None:
        return {
            "decision": "review",
            "reason": f"No policy configured for risk level: {risk_level}"
        }

    reasons = {
        "block": f"{risk_level.title()} risk finding violates the security policy.",
        "warn": f"{risk_level.title()} risk finding requires attention.",
        "allow": f"{risk_level.title()} risk finding is permitted."
    }

    return {
        "decision": action,
        "reason": reasons[action]
    }


def evaluate_scan(findings: list, policy: dict | None = None) -> dict:
    """
    Evaluate all findings and determine the pipeline decision.
    """

    results = [
        evaluate_finding(finding, policy)
        for finding in findings
    ]

    blocked_count = sum(
        result["decision"] == "block"
        for result in results
    )

    warning_count = sum(
        result["decision"] == "warn"
        for result in results
    )

    review_count = sum(
        result["decision"] == "review"
        for result in results
    )

    if blocked_count > 0 or review_count > 0:
        pipeline_status = "blocked"
    else:
        pipeline_status = "passed"

    return {
        "pipeline_status": pipeline_status,
        "total_findings": len(findings),
        "blocked_findings": blocked_count,
        "warning_findings": warning_count,
        "review_findings": review_count,
        "decisions": results
    }
