Feature: Floor: a notification names its applet and goes when its window goes, whatever modules are loaded
  The kernel keeps NAP-NOTIFY. It names the applet a notification came from from the window's
  verified summary, never from what the applet says, and withdraws a window's notifications when
  the window is removed. Without a notifications module, the host draws them (D-061, D-081).

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario Outline: an applet's notification is accepted and named after its applet
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool
    And a mounted applet granted "notify" that has said hello
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then the applet's notification was accepted
    And the person was told "Lunch?" by the applet "Chat"

    Examples:
      | modules |
      | kernl's |
      | no      |

  Scenario: without a notifications module the host draws an applet's notification for its window
    Given the shell loads no modules
    And a kernl shell over that host and pool
    And a mounted applet granted "notify" that has said hello
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then the host was told "Lunch?" with the body "at noon" for the applet's window
    And the applet was told the shell offers "toasts"

  Scenario: without a notifications module no applet is given permission
    Given the shell loads no modules
    And a kernl shell over that host and pool
    And a mounted applet granted "notify" that has said hello
    When the applet asks for permission to notify
    Then the applet was told permission is "not granted"

  Scenario: closing a window takes its notifications out of the list
    Given the shell loads kernl's modules
    And a kernl shell over that host and pool
    And a mounted applet granted "notify" that has said hello
    When the applet sends the notification "Lunch?" with the body "at noon"
    And the shell closes the mounted applet
    Then the notification list is empty

  Scenario Outline: the shell's own notices must be of a kind its owner declared
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool
    When the host raises a notice of the undeclared kind "shell.nothing"
    Then it was refused with "invalid:notice-undeclared:shell.nothing"

    Examples:
      | modules |
      | kernl's |
      | no      |
