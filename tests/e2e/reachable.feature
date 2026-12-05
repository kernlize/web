Feature: Everything on screen is reachable
  The person at the keyboard can reach every part of every surface the shell shows them, whatever
  the size of their window (D-084). Nothing is hidden past an edge that a wheel, a trackpad or a
  keyboard cannot scroll to.

  Scenario Outline: The longest sign-in screen fits any window
    Given a window <size>
    And a remembered identity and a wallet that is not ready
    When the person opens "Other sign-in options"
    Then no part of the screen is hidden past an edge
    And the wheel reaches the last option and back to the top

    Examples:
      | size                                      |
      | of a short laptop, 1280×600               |
      | tall and narrow, 830×1000                 |
      | just wide enough for the full bar, 730×700 |
      | of a phone, 390×844                       |
      | small and short, 360×480                  |

  Scenario: The bar folds before anything on it leaves the window
    Given a window too narrow for every control on the bar
    Then the bar folds its controls into one menu
    And Settings and Sign out are reachable from it

  Scenario: Preview stays labelled when the bar folds
    Given the preview is open in a window too narrow for the full bar
    Then the preview badge is visible in the bar with Menu closed

  Scenario: Every test checks the screen it ends on
    Given any end-to-end test
    When it finishes on a screen where a box hides content nothing can scroll to
    Then it fails and names the box and what sticks out of it

  Scenario: A minimised window in a folded bar comes back from the menu
    Given a window too narrow to show the dock beside the rest of the bar
    When the person minimises the Settings window
    Then the bar folds with the window still reachable
    And Menu lists it under "Minimised windows"
    When the person clicks it there
    Then the window is visible again and the menu closes

  Scenario: Workspace controls stay reachable as a phone rotates
    Given a landscape phone with the preview open
    When the person opens Menu
    Then Workspace and its layout control are first in the menu
    And changing the layout closes the menu
    And widening the shell shows the chosen layout inline again

  Scenario: An empty compact desktop has a single launcher in the centre
    Given a phone showing the empty workspace
    Then the workspace shows an "Open an applet" button instead of shortcut instructions
    And the top bar has no launcher button
    When the person opens an applet from the centre button
    Then they can open another applet from Menu
