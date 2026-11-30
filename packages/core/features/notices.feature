Feature: One path for the shell's own notices
  A kernel part, a module and the host each tell the person something through one call, with a
  kind they declared. The kind names its owner, so one owner cannot speak as another, and a notice
  raised before a sink is attached is held until one is (D-081).

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario: the host raises a kind it declared, and it reaches the list
    Given a kernl shell with the notifications module and the host kind "shell.saved"
    When the host raises a "shell.saved" notice "Saved"
    Then the notification list holds "Saved" from "kernl"

  Scenario: a module raises a kind it declared, even while it is being set up
    Given a kernl shell with the notifications module and a module that says "Hello" as it sets up
    Then the notification list holds "Hello" from "kernl"

  Scenario: a kind outside its owner's name is refused before the shell is built
    When a kernl shell is composed with a module declaring the kind "other.thing"
    Then it was refused with "invalid:notice-kind:other.thing"

  Scenario: a second module that draws notifications is refused
    When a kernl shell is composed with two notifications modules
    Then it was refused with "invalid:module-duplicate-sink:second"

  Scenario: a notice can be taken back
    Given a kernl shell with the notifications module and the host kind "shell.saved"
    When the host raises a "shell.saved" notice "Saved" and takes it back
    Then the notification list is empty

  Scenario: a notice can be acted on
    Given a kernl shell with the notifications module and the host kind "shell.saved"
    When the host raises a "shell.saved" notice "Saved" with the action "undo"
    And the person chooses "undo" on "Saved"
    Then the host heard the action "undo"

  Scenario: a host that names no modules hands its notification options to kernl's own
    Given a kernl shell with kernl's modules whose list opens as a drawer
    Then the notification list opens as a drawer
