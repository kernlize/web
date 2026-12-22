Feature: Install a stack without opening applets
  A stack button describes the action the person picked, even during lookup.

  Scenario: A stack's address opens the stack, not an applet
    Given a stack of two applets with one marked to start
    When the person opens the shell at the stack's address
    Then the stack's own review is shown, not an applet's
    And only the applet its publisher marked to start is ticked
    When the person confirms
    Then that applet runs and the other is installed without a window

  Scenario: Backing out of a stack's address installs nothing
    Given a stack of two applets with one marked to start
    When the person opens the shell at the stack's address
    And the person chooses Back
    Then neither applet is in Yours
    And no window was opened

  Scenario Outline: An install-only action never says it is opening
    Given a stack of two applets with one marked to start
    When the person chooses Install all <choice>
    Then the stack buttons keep their words while disabled during lookup
    And neither stack says Opening on the next frame
    And both applets appear in Yours without opening a window

    Examples:
      | choice                   |
      | with the separate button |
      | with nothing ticked      |
