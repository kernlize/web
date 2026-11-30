Feature: Notifications: quiet by default, shaped by the person
  The notifications module decides where each notification shows: the list, a pop-up, or outside
  kernl. An applet's grant allows quiet delivery; only the person makes it louder, and only their
  standing choice refuses one (D-080).

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"
    And a kernl shell with the notifications module
    And a mounted applet granted "notify" that has said hello

  Scenario: an applet's notification goes to the list and pops up, and never outside on its own
    Given the browser allows notifications and the page is hidden
    And outside kernl is on
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then the notification list holds "Lunch?" from "Chat"
    And "Lunch?" pops up
    And nothing was shown outside kernl

  Scenario: an applet's channel cannot make itself loud
    When the applet registers the channel "alarms" labelled "Alarms" at "urgent"
    Then "Chat" kind "alarms" shows in "list,popup"

  Scenario: a low notification only goes to the list
    When the applet sends a "low" notification "Synced"
    Then the notification list holds "Synced" from "Chat"
    And nothing pops up

  Scenario: muting the applet refuses its notifications
    When the person mutes "Chat"
    And the applet sends the notification "Lunch?" with the body "at noon"
    Then the applet's notification was refused with "permission denied"
    And the notification list is empty

  Scenario: unticking every place for a kind refuses it
    When the person unticks "list,popup" for "Chat" kind "default"
    And the applet sends the notification "Lunch?" with the body "at noon"
    Then the applet's notification was refused with "permission denied"

  Scenario: do not disturb holds pop-ups and refuses nothing
    When the person turns on do not disturb
    And the applet sends the notification "Lunch?" with the body "at noon"
    Then the applet's notification was accepted
    And the notification list holds "Lunch?" from "Chat"
    And nothing pops up

  Scenario: urgent from an applet the person did not allow does not break through do not disturb
    When the person turns on do not disturb
    And the applet sends an "urgent" notification "Wake up"
    Then nothing pops up

  Scenario: the window the person is in does not pop up
    Given the person is in the applet's window
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then the notification list holds "Lunch?" from "Chat"
    And nothing pops up

  Scenario: an allowed applet reaches outside kernl while the page is hidden
    Given the browser allows notifications and the page is hidden
    And outside kernl is on
    And the person allowed "Chat"
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then "Chat: Lunch?" was shown outside kernl with the body "at noon"

  Scenario: nothing goes outside kernl while the person is looking at it
    Given the browser allows notifications and the page is visible
    And outside kernl is on
    And the person allowed "Chat"
    When the applet sends the notification "Lunch?" with the body "at noon"
    Then nothing was shown outside kernl

  Scenario: too many notifications from one applet are refused
    Given the module allows 3 notifications a minute from one applet
    When the applet sends 4 notifications in a minute
    Then the last was refused with "rate limited"

  Scenario: opening a notification tells the applet and brings its window forward
    When the applet sends the notification "Lunch?" with the body "at noon"
    And the person opens "Lunch?"
    Then the applet was told "notify.clicked"
    And the host was asked to bring the applet's window forward
    And "Lunch?" is read

  Scenario: an action reaches the applet
    When the applet sends "Call" with the actions "answer,decline"
    And the person chooses "answer" on "Call"
    Then the applet was told it chose "answer"

  Scenario: a pop-up that runs out says nothing to the applet, and removing the item does
    When the applet sends the notification "Lunch?" with the body "at noon"
    And the pop-up runs out
    Then nothing pops up
    And the applet was not told "notify.dismissed"
    When the person removes "Lunch?"
    Then the applet was told "notify.dismissed"

  Scenario: the applet takes its notification back
    When the applet sends the notification "Lunch?" with the body "at noon"
    And the applet dismisses its notification
    Then the notification list is empty

  Scenario: a badge shows until its window goes
    When the applet sets its badge to 3
    Then the applet's window has the badge 3
    When the shell closes the mounted applet
    Then no window has a badge

  Scenario: grouping and folding never drop anything
    When the applet sends the notification "Lunch?" with the body "at noon"
    And the applet sends the notification "Lunch?" with the body "at one"
    Then grouped by "applet" the list shows 1 group "Chat" with 1 item folding 1
    And grouped by "none" without folding the list shows 2 items

  Scenario: clearing the list tells every applet
    When the applet sends the notification "Lunch?" with the body "at noon"
    And the person clears the list
    Then the notification list is empty
    And the applet was told "notify.dismissed"
