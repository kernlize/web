Feature: The bell, its list and both settings views
  The view models a shell draws its notifications from (D-081): the bell's count, the list as
  the person grouped it, the line about notifications outside kernl, and the settings both the
  Settings window and the list itself show, over one api so a change in one shows in the other.

  Background:
    Given the notifications over a browser that has not been asked

  Scenario: the bell counts what is unread, and never shows more than 99+
    When "Chat" notifies "Lunch?"
    Then the bell reads "1"
    And the bell reads "" for 0, "7" for 7 and "99+" for 120

  Scenario: the banner offers to ask the browser, and goes once it allows
    Then the banner is "ask"
    When the browser will allow notifications and the person turns them on from the banner
    Then the banner is gone
    And outside kernl is now on

  Scenario: the banner says the browser blocks kernl, and can be dismissed
    Given the browser blocks notifications
    Then the banner is "blocked"
    When the person dismisses the banner
    Then the banner is gone

  Scenario: the list opens, turns to its settings, and closes back to the list
    When the person opens the list
    And the person turns to the settings inside the list
    Then the list is open on "settings"
    When the person closes the list
    Then the list is closed on "list"

  Scenario: opening a notification closes the list; marking and clearing act on all
    When "Chat" notifies "Lunch?"
    And "Chat" notifies "Dinner?"
    And the person opens the list
    And the person opens "Lunch?" from the list
    Then the list is closed on "list"
    And the bell reads "1"
    When the person marks all read
    Then the bell reads ""
    When the person takes "Dinner?" off the list
    And "Chat" notifies "Again"
    And the person dismisses the pop-up "Again"
    And the person clears everything from the list
    Then the list is empty

  Scenario: both settings views draw the same rows, and a change in one shows in both
    When "Chat" notifies "Lunch?"
    Then the settings rows read "Chat: Other list,popup"
    When in the settings the person unticks "popup" for "Chat" kind "default"
    Then the settings rows read "Chat: Other list"
    When the person switches off "Chat" in the settings
    Then the row "Chat" is off
    And the list's own settings show "Chat"

  Scenario: times read as the list shows them
    Then times read "now" for 10 seconds, "2m" for 2 minutes, "3h" for 3 hours, a weekday for 3 days and a date for 30 days
