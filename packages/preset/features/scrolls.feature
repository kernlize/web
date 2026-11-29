Feature: The store runs on a scroll
  The preview's store lists whatever the scroll in its store slot displays
  (D-077). The built-in makes the store's old requests; the person can swap it
  for a published scroll, pinned by its event id, and back (D-078).

  Background:
    Given a preview of the shipped samples with the shipped sample scrolls on its relays
    And a shell composed from that preview, signed in with a throwaway identity

  Scenario: The built-in store scroll lists every sample with the store's two requests
    When the store is listed
    Then the store shows "Notes, Profiles, Pulse"
    And the store was listed by the built-in "kernl store"
    And the scroll asked for '{"kinds":[35129,15129],"limit":500} | {"kinds":[5],"#k":["35129","15129"],"limit":500}'

  Scenario: The Scrolls tab lists the built-in first, then the published samples
    When the scrolls are browsed
    Then the scrolls listed are "kernl store, Follows only, Writing" in some order after the built-in
    And "Follows only" fits the store
    And "Writing" fits the store

  Scenario: Swapping to Writing lists only applets tagged writing, and the built-in comes back on reset
    When the person uses "Writing" for the store
    And the store is listed
    Then the store shows "Notes"
    And the store was listed by "Writing"
    When the person goes back to the built-in
    And the store is listed
    Then the store shows "Notes, Profiles, Pulse"

  Scenario: A dry run shows a scroll's first requests and sends nothing
    When "Follows only" is run without the network
    Then its first request asks for the person's follow list

  Scenario: A chosen scroll that no relay has fails, and nothing falls back
    Given the store's slot points at a scroll no relay has
    When the store is listed
    Then the store shows nothing
    And the listing failed with "unavailable:scroll-not-found"
