Feature: Approved Outbox reads reuse public events
  The shell shares verified public observations between applets of the same identity.
  Every replay still matches the filter and an observed relay in the approved plan.

  Scenario: A reopened subscription replays once before its relay opens
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet subscribes to the tree on "wss://nos.lol, wss://relay.routstr.com"
    Then the cached tree event is sent before opening the two approved relays
    And a live copy from the same relay does not repeat the event
    And a live copy from another approved relay adds its observed hint

  Scenario Outline: Cache replay requires a matching approved read
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When an Outbox read changes its <boundary>
    Then no cached Outbox event is sent

    Examples:
      | boundary          |
      | relay plan        |
      | filter author     |
      | routed author     |
      | filter tag        |
      | firewall answer   |
      | subscription close |
      | window teardown   |
      | permission revocation |
      | capability revocation |

  Scenario: A query still waits for the approved relays and merges cached matches
    Given a previously observed Outbox tree event on "wss://nos.lol"
    And "wss://relay.routstr.com" holds back the end of its stored events
    When its applet queries the tree on "wss://nos.lol, wss://relay.routstr.com"
    Then the applet has had no answer to its query
    When the held relay ends its stored events
    Then the one-shot query answers only after the approved relays, with the cached event and its observed hint

  Scenario Outline: An event outside the cache policy stays live only
    Given an Outbox relay sent <event>
    When its applet subscribes to the same Outbox filters and relay again
    Then no cached Outbox event is sent

    Examples:
      | event                         |
      | a private relay's tree event  |
      | a draft on a public relay     |
      | a gift wrap on a public relay |
      | a private group message on a public relay |
      | a note from a relay once authenticated |
      | an invalid signature          |
      | a nonmatching public event    |

  Scenario: A query merges duplicate relay results without claiming every relay saw the cached event
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet queries the two relays with the cached event and a new tree event online
    Then the query returns both events once and keeps the cached event's observed hint

  Scenario: Unreadable or unwritable storage does not stop live Outbox
    Given Outbox storage cannot be read or written
    When its applet subscribes with a matching event on a public relay
    Then live Outbox still sends the event

  Scenario: Query limit applies to the merged result
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet queries with a limit of one and a newer event online
    Then only the newer event is returned at the query deadline

  Scenario: Closing a subscription by its id leaves other subscriptions active
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When the applet opens two live reads and closes the first
    Then only the second read receives another live event

  Scenario: Closing during synchronous cache delivery prevents opening the relay
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When the applet closes its subscription while receiving the cached event
    Then the cached event is delivered but no relay is opened

  Scenario: A second denied subscription does not interrupt its sibling
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When the first subscription is approved and a second subscription is denied
    Then the cache is sent only to the approved subscription

  Scenario: Equal-timestamp query events are ordered by id when applying a limit
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet queries with a limit of one and another event at the same time
    Then the lower event id is returned at the query deadline

  Scenario: Lookup by id continues to use the existing Outbox router
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet looks up the event by id
    Then that id lookup contacts the relay normally

  Scenario: Another applet can reuse observations for the same identity
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When a different applet subscribes without changing identity
    Then it receives the cached tree event before its relay opens

  Scenario: A different identity cannot reuse an observation from the same relay
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When a different applet subscribes after the shell changes identity
    Then no cached Outbox event is sent

  Scenario: An anonymous read does not warm a later signed-in read
    Given a signed public note received while signed out
    When its applet subscribes after signing in
    Then no cached Outbox event is sent

  Scenario: A relay-only subscription filter can fill the approved cache
    Given a live Outbox subscription filtered by the relay returned a signed note
    When its applet subscribes to notes on "wss://relay.routstr.com"
    Then no cached Outbox event is sent
    When its applet subscribes to notes on "wss://nos.lol"
    Then the cached note is sent with its observed relay hint

  Scenario: A query on one relay still cannot supply cache provenance
    Given a one-shot Outbox query returned a signed profile
    When its applet subscribes to the same Outbox filters and relay again
    Then no cached Outbox event is sent

  Scenario: Deletions are delivered live and do not change cached tree observations
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet explicitly subscribes to the author's deletion
    Then the deletion is delivered live but not cached and the tree event still replays

  Scenario: A filter limit applies once to the merged query
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet queries with a filter limit of one and a newer event online
    Then only the newer event is returned at the query deadline

  Scenario: Query filter limits are independent before applying the overall limit
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet queries with independently limited filters and an overall limit
    Then the query returns the newest match from each limited filter

  Scenario: A tab can replay old observations after reloading
    Given a browser Outbox cache has a public tree observation from weeks ago
    When the same tab reopens its Outbox cache
    Then the old tree event still replays on its observed relay
    And another tab cannot replay the observation

  Scenario: The browser Outbox cache evicts by observation order across tabs only above the byte budget
    Given two tabs have filled their shared Outbox byte budget with multibyte events
    When the first tab observes its old event again and the second tab observes one more event
    Then only the least recently observed event is evicted from the shared byte budget

  Scenario: A cache read that finishes after closing cannot replay or open a relay
    Given an approved Outbox subscription is waiting for browser cache replay
    When the applet closes the subscription before the cache read finishes
    Then no cached Outbox event is sent
    And no relay subscription opens after the cache read finishes

  Scenario: Switching identities during replay does not deliver the old observations
    Given an approved Outbox subscription is waiting for browser cache replay
    When the identity changes before the cache read finishes
    Then no cached Outbox event is sent
    And no relay subscription opens after the cache read finishes

  Scenario: Slow cache storage does not hold a live subscription indefinitely
    Given an approved Outbox subscription is waiting for browser cache replay
    When its browser cache read does not finish in time
    Then the live Outbox relay opens without cached events

  Scenario: Persisted records still need a valid signature and approved provenance
    Given invalid and out-of-plan records sit beside a signed browser Outbox observation
    When its applet subscribes to the tree on "wss://nos.lol"
    Then only the signed observation replays with its approved source hint

  Scenario: Storing an event from another relay keeps one event body and both source hints
    Given the browser Outbox cache observed an oversized record and one event from two relays
    Then only the eligible event remains in the cache with both observed relay hints
    And browser schema changes release the cache connection

  Scenario: Browser storage keeps the same event's relay provenance separate for each identity
    Given the same browser tab observed an event on different relays for two identities
    Then the browser keeps a separate relay list for each identity

  Scenario: Browser storage drops observations without an identity when upgrading
    Given the old browser Outbox cache has an observation without an identity
    When the same tab reopens its Outbox cache
    Then the unscoped observation is not available

  Scenario Outline: Missing or private connection evidence does not stop live delivery
    Given an open Outbox subscription with <connection>
    When its subscribed connection sends a public note
    Then the live note arrives but is not replayed by a later read

    Examples:
      | connection                                  |
      | an authenticated connection replaced in the pool |
      | a connection without authentication telemetry |
      | an observable-backed relay group |

  Scenario: An identity change retires an already open Outbox subscription
    Given an open Outbox subscription with an unauthenticated connection
    When the identity changes after the live relay opens
    Then the live relay is released and the subscription closes exactly once

  Scenario: A relay-only filter does not bypass its local bounds or borrow them from another filter
    Given a public note delivered on a mixed subscription matches no single filter's local bounds
    When its applet subscribes to notes on "wss://nos.lol"
    Then no cached Outbox event is sent

  Scenario: The legacy live path closes its transport on identity change
    Given an open Outbox subscription with a legacy router
    When the identity changes after the live relay opens
    Then the live relay is released and the subscription closes exactly once
