Feature: The windows a page reload opens again
  A refresh used to leave the person with an empty desktop. The shell now writes
  down the applet windows it has open, and opens them again on the next boot,
  in the order they were opened, with the same window focused and the same ones
  minimised (D-094). Windows are the applets' own windows only: the launcher and
  Settings are how the person gets somewhere, not somewhere they were.

  Scenario: a refresh opens the applet windows again, in opening order, and the focused one keeps focus
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the applet "pulse" can be opened again
    And the applet "profiles" can be opened again
    And the shell last left the windows "notes focused, pulse, profiles"
    When the shell restores its windows
    Then the shell opened the applets "notes, pulse, profiles"
    And the applet "notes" has the person's attention
    And the person was told nothing about the restore

  Scenario: a window the person opened while the restore ran keeps their attention
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the shell last left the windows "notes focused"
    And the person is already in a window of their own
    When the shell restores its windows
    Then the shell opened the applets "notes"
    And no window has the person's attention

  Scenario: the desktop says which applets it is reopening while it does
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the applet "pulse" can be opened again
    And the shell last left the windows "notes focused, pulse"
    When the shell restores its windows
    Then the desktop said "Reopening notes and pulse…" while it restored
    And the desktop said "Reopening pulse…" while it restored
    And the desktop stopped saying it was reopening
    And the person was told nothing about the restore

  Scenario: one window is named while it reopens
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the shell last left the windows "notes"
    When the shell restores its windows
    Then the desktop said "Reopening notes…" while it restored
    And the desktop stopped saying it was reopening

  Scenario: more than two windows are counted while they reopen
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the applet "pulse" can be opened again
    And the applet "profiles" can be opened again
    And the shell last left the windows "notes, pulse, profiles"
    When the shell restores its windows
    Then the desktop said "Reopening 3 applets…" while it restored
    And the desktop said "Reopening pulse and profiles…" while it restored
    And the desktop stopped saying it was reopening

  Scenario: with nothing remembered the desktop says nothing while it restores
    Given an empty shell storage for the window session
    When the shell restores its windows
    Then the desktop said nothing while it restored
    And the desktop stopped saying it was reopening

  Scenario: a minimised window comes back minimised
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the applet "pulse" can be opened again
    And the shell last left the windows "notes, pulse minimised"
    When the shell restores its windows
    Then the shell opened the applets "notes, pulse"
    And the applet "pulse" is minimised
    And no window has the person's attention

  Scenario: a window that was focused and minimised comes back minimised, with nothing focused
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the shell last left the windows "notes minimised focused"
    When the shell restores its windows
    Then the shell opened the applets "notes"
    And the applet "notes" is minimised
    And no window has the person's attention

  Scenario: with no applet window open the shell writes nothing down, and a refresh opens nothing
    Given an empty shell storage for the window session
    When the shell writes down its windows ""
    Then the shell has no window session stored
    When the shell restores its windows
    Then the shell opened the applets ""

  Scenario: a window whose applet was stopped is not written down
    Given an empty shell storage for the window session
    When the shell writes down its windows "notes, pulse stopped"
    Then the shell has written down the windows "notes"

  Scenario: only the twelve most recently opened windows are written down
    Given an empty shell storage for the window session
    And fourteen applets open in turn
    Then the shell has written down 12 windows
    And the shell has written down the most recently opened windows

  Scenario: a blocked applet is left out, and the windows after it still open
    Given an empty shell storage for the window session
    And the applet "notes" can be opened again
    And the applet "pulse" is blocked
    And the applet "profiles" can be opened again
    And the shell last left the windows "notes focused, pulse, profiles"
    When the shell restores its windows
    Then the shell opened the applets "notes, profiles"
    And the applet "notes" has the person's attention
    And the person was told nothing about the restore

  Scenario: an applet that cannot be reached does not stop the others, and the person is told once
    Given an empty shell storage for the window session
    And the applet "notes" cannot be reached again
    And the applet "pulse" can be opened again
    And the applet "profiles" cannot be opened again
    And the shell last left the windows "notes, pulse, profiles"
    When the shell restores its windows
    Then the shell opened the applets "pulse"
    And the person was told once that "notes and profiles" were not opened again
    And the shell has written down the windows "pulse"

  Scenario: one applet that did not open is named in the singular, and the session is emptied
    Given an empty shell storage for the window session
    And the applet "notes" cannot be reached again
    And the shell last left the windows "notes"
    When the shell restores its windows
    Then the shell opened the applets ""
    And the person was told once that "notes" were not opened again
    And the shell has no window session stored

  Scenario: three applets that did not open are named in a list
    Given an empty shell storage for the window session
    And the applet "notes" cannot be reached again
    And the applet "pulse" cannot be reached again
    And the applet "profiles" cannot be reached again
    And the shell last left the windows "notes, pulse, profiles"
    When the shell restores its windows
    Then the shell opened the applets ""
    And the person was told once that "notes, pulse and profiles" were not opened again
    And the shell has no window session stored

  Scenario: a failure is left in the console when the shell has nowhere else to put it
    Given an empty shell storage for the window session
    And the applet "notes" cannot be reached again
    And the shell last left the windows "notes"
    When the shell restores its windows, catching nothing
    Then the shell opened the applets ""
    And the reason was left in the console
    And the person was told once that "notes" were not opened again

  Scenario: a damaged value opens nothing
    Given the shell storage holds "not json" under the window session key
    When the shell restores its windows
    Then the shell opened the applets ""
    And the person was told nothing about the restore

  Scenario: a value that is not a list opens nothing
    Given the shell storage holds "{}" under the window session key
    When the shell restores its windows
    Then the shell opened the applets ""
    And the person was told nothing about the restore

  Scenario: a window written without its title, or without how it sat, is dropped when it is read
    Given the shell storage holds "[{\"address\":\"naddr1notes\"},{\"address\":\"naddr1pulse\",\"title\":\"pulse\",\"minimised\":\"yes\"}]" under the window session key
    When the shell restores its windows
    Then the shell opened the applets ""
    And the person was told nothing about the restore

  Scenario: an entry that is not a window, or names no applet, is dropped when it is read
    Given the shell storage holds "[null,{\"address\":\"\",\"title\":\"notes\"}]" under the window session key
    When the shell restores its windows
    Then the shell opened the applets ""
    And the person was told nothing about the restore

  Scenario: signing out takes the desktop with it
    Given an empty shell storage for the window session
    And an applet window the live shell wrote down
    When the person signs out
    Then the shell has no window session stored
    And a reload opens no window

  Scenario: the preview keeps its own windows apart from the live shell's
    Given an empty shell storage for the window session
    And an applet window the live shell wrote down
    Then the preview's view of the window session holds nothing
