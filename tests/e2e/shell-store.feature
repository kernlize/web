Feature: Install a stack without opening applets
  A stack button describes the action the person picked, even during lookup.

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
