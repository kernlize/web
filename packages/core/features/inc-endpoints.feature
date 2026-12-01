Feature: Applets reach each other by the id the runtime gives them
  NAP-INC (napplet/naps at 377bf939) names a peer by an endpoint identifier the
  runtime assigns to each live window, never by the applet's manifest `d` tag.
  An applet learns a peer's identifier from what that peer sent it, so two
  windows of one applet are two peers.

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"
    And a kernl shell whose host answers firewall questions
    And two windows of the applet that have said hello

  Scenario: a peer is reached by the sender id it emitted under
    When the second window subscribes to "napplet:ping"
    And the first window emits on "napplet:ping"
    Then the second window hears it from a sender that is not the applet's d tag
    When the second window opens a channel to that sender
    Then the channel opens to that sender
    And the first window is told the channel was opened by a different sender

  Scenario: a peer addressed by its d tag is not found
    When the second window opens a channel to "chat"
    Then the second window's channel open fails with "target not found"
