Feature: Approved Outbox reads reuse signed events
  Queries and subscriptions fill one tab-local cache across applets and identities.
  An approved read replays matching signed events without claiming they came from its relays.

  Scenario: A reopened subscription replays once before its relay opens
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet subscribes to the tree on "wss://nos.lol, wss://relay.routstr.com"
    Then the cached tree event is sent before opening the two approved relays
    And a live copy adds its relay hint once
    And a live copy from another approved relay adds its observed hint

  Scenario Outline: Cache replay requires a matching approved read
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When an Outbox read changes its <boundary>
    Then no cached Outbox event is sent

    Examples:
      | boundary          |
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
    When its applet queries Outbox on "wss://nos.lol, wss://relay.routstr.com"
    Then the applet has had no answer to its query
    When the held relay ends its stored events
    Then the one-shot query answers only after the approved relays, with the cached event and no relay hint

  Scenario Outline: An event outside the cache policy stays live only
    Given an Outbox relay sent <event>
    When its applet subscribes to the same Outbox filters and relay again
    Then no cached Outbox event is sent

    Examples:
      | event                         |
      | an ephemeral event            |
      | an invalid signature          |
      | a nonmatching public event    |

  Scenario: A query fills the cache for a later subscription on a different relay
    Given a previously observed Outbox note on "wss://first.example"
    When its applet queries the two relays with the cached note and a new note online
    Then the query returns both live events once and they replay without hints on a different relay

  Scenario: A one-shot query can reuse events from an earlier one-shot query
    Given an Outbox query returned a signed profile
    When its applet queries Outbox on "wss://another.example"
    Then the profile is returned from the cache without a relay hint

  Scenario: A relay-only subscription filter can still fill the cache
    Given a live Outbox subscription filtered by the relay returned a signed note
    When its applet subscribes to notes on another relay
    Then the cached note is sent before opening the relay

  Scenario: A denied Outbox query neither contacts a relay nor replays cached events
    Given a previously observed Outbox note on "wss://first.example"
    When a query for the note is denied
    Then the query fails with no events and no relay contact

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

  Scenario: Another applet can reuse observations after the shell changes identity
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When a different applet subscribes after the shell changes identity
    Then it receives the cached tree event before its relay opens

  Scenario: Deletions can replay and do not remove cached events
    Given a previously observed Outbox tree event on "wss://nos.lol"
    When its applet explicitly subscribes to the author's deletion
    Then the deletion and its target can both replay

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
    Then the old event remains in the tab cache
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

  Scenario: Slow cache storage does not hold a live subscription indefinitely
    Given an approved Outbox subscription is waiting for browser cache replay
    When its browser cache read does not finish in time
    Then the live Outbox relay opens without cached events

  Scenario: Persisted records must be signed and non-ephemeral
    Given invalid and ephemeral records sit beside a signed browser Outbox event
    When its applet subscribes to the tree on "wss://nos.lol"
    Then only the signed non-ephemeral event replays without a relay hint

  Scenario: Storing the same event twice keeps one event body
    Given the browser Outbox cache observed an oversized record and one event twice
    Then only the eligible event remains in the cache
    And browser schema changes release the cache connection
