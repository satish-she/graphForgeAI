from connectors.graph.writer import build_ownership_signal


def test_commit_history_fallback_generates_service_ownership_signal():
    evidence, confidence = build_ownership_signal(commit_match=True, pr_match=False, has_codeowners=False)

    assert 'commit_history' in evidence
    assert confidence >= 25


def test_codeowners_and_commit_history_affect_service_ownership_confidence():
    evidence, confidence = build_ownership_signal(commit_match=True, pr_match=False, has_codeowners=True)

    assert 'codeowners' in evidence
    assert 'commit_history' in evidence
    assert confidence >= 60
