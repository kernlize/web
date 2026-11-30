Feature: An applet asks to notify
  The `notify` grant allows quiet delivery. When an applet asks for permission, the person is
  asked once: Allow lets that exact code reach them outside kernl, Never mutes the applet, and Not
  now leaves it quiet for this visit. Nobody answering is not an allow (D-067, D-080).

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario: Allow is remembered for this code and not asked again
    Given a kernl shell with the notifications module whose person answers "allow"
    And a mounted applet granted "notify" that has said hello
    When the applet asks for permission to notify
    Then the person was asked "Chat wants to notify you"
    And the applet was told permission is "granted"
    When the applet asks for permission to notify
    Then the person was asked 1 time

  Scenario: Never mutes the applet
    Given a kernl shell with the notifications module whose person answers "never"
    And a mounted applet granted "notify" that has said hello
    When the applet asks for permission to notify
    Then the applet was told permission is "not granted"
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then the applet's notification was refused with "permission denied"

  Scenario: Not now keeps it quiet for this visit without asking again
    Given a kernl shell with the notifications module whose person answers "later"
    And a mounted applet granted "notify" that has said hello
    When the applet asks for permission to notify
    And the applet asks for permission to notify
    Then the applet was told permission is "not granted"
    And the person was asked 1 time
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then the applet's notification was accepted

  Scenario: nobody to ask is not an allow
    Given a kernl shell with the notifications module and nothing to draw the question
    And a mounted applet granted "notify" that has said hello
    When the applet asks for permission to notify
    Then the applet was told permission is "not granted"
