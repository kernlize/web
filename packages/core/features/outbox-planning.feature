Feature: An Outbox read is planned without waiting on a relay list
  kehto opens a planned subscription only after the plan resolves, so the
  shell's own relay-list lookup stands in front of every author-routed read.
  A list that is slow, missing or refused must not hold that read: the shell
  stops waiting for it, and the read goes to the relays the shell writes to.

  Scenario: A relay list that has not arrived does not hold the read
    Given an author whose relay list answers after 3 seconds
    When the applet subscribes to that author's tree
    Then the read is planned onto "wss://nos.lol" before the list arrives
    And the applet receives the tree event

  Scenario: A relay list that answers routes the read to the author's relays
    Given an author whose relay list names "wss://author.example.com"
    When the applet subscribes to that author's tree
    Then the read is planned onto "wss://author.example.com"

  Scenario: An author who has published no relay list is read from the shell's relays
    Given an author with no relay list
    When the applet subscribes to that author's tree
    Then the read is planned onto "wss://nos.lol"
    And the applet receives the tree event
