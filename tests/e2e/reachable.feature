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
    Then the bar folds the workspace and service controls into one menu
    And Settings and Sign out are reachable from it

  Scenario: Preview stays labelled when the bar folds
    Given the preview is open in a window too narrow for the full bar
    Then the preview badge is visible in the bar with Menu closed

  Scenario: Every test checks the screen it ends on
    Given any end-to-end test
    When it finishes on a screen where a box hides content nothing can scroll to
    Then it fails and names the box and what sticks out of it

  Scenario: Open windows stay beside the launcher when the bar folds
    Given two applets are open on a phone
    Then the bar shows the launcher and both applet tabs without opening Menu
    And the focused applet is marked current
    When the person chooses the other applet's tab
    Then that applet has focus without reloading either applet

  Scenario: A minimised window comes back from its tab
    Given the Settings window is open in a folded bar
    When the person minimises Settings
    Then Settings remains in the tab strip
    When the person chooses the Settings tab
    Then Settings is visible again without opening Menu

  Scenario: The tab strip scrolls independently of the header
    Given more open windows than the strip can fit
    When the person scrolls sideways or tabs to a window outside the visible strip
    Then they can reach that window's tab
    And the launcher and Menu stay visible

  Scenario: A crowded bar drops words before it drops a control
    Given two applets are open in a window wide enough to keep the bar whole
    Then both tabs sit whole beside the launcher
    And the launcher, the guard, the layout control and every service stay on the bar
    And the wordmark and the launcher's label give way for them
    When the window narrows past what the controls need
    Then the bar folds them into one menu, and the tabs stay on the bar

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
    Then they can open another applet from the bar beside the first applet tab

  Scenario: Resizing an empty workspace never shows two launchers
    Given a wide window showing the empty workspace
    When the window shrinks to phone width
    Then the centre launcher replaces the bar launcher without waiting for the bar to fold

  Scenario: Open stack members share one tab beside the launcher
    Given I have opened applets from a stack
    Then one tab shows the stack name above its current applet and a dropdown arrow
    When I open the dropdown
    Then it lists only the stack's open windows
    When I choose a member
    Then its window comes forward and its name appears on the tab
