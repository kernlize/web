Feature: An Outbox read over a real relay does not wait for a silent relay-list lookup
  The shell's only lookup relay is also one it writes to. It never answers
  the relay-list request, but can serve the tree once the read opens there.

  Scenario: A relay that stays silent on the author's list still serves the author's tree
    Given a loopback write relay that holds an author's tree but ignores their relay-list request
    When the applet opens a live Outbox subscription to the author's tree
    Then the relay received the list request before the tree subscription
    And the applet received the signed tree within 2500 ms
