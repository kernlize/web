Feature: Keyboard focus for a queued intent handler review

  Scenario: Consent has priority over reviewing a handler's grants
    Given the person opened only Notes from the Basics stack
    And Notes is waiting for consent to update a profile
    When Notes asks Profiles to open a profile
    Then consent keeps keyboard focus
    When the person denies the update
    Then the handler review receives keyboard focus
    When the person edits a grant and another consent prompt interrupts
    Then dismissing that prompt returns focus to the review without losing the edit
