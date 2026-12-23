Feature: Floor: a write that replaces or erases the person's record waits for them, whatever modules are loaded
  Every write the shell signs for an applet that replaces or erases part of
  the person's public record is shown as what it changes and waits for their
  answer. A module that publishes goes through the same gate (SOUL §2, D-061).

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario Outline: a profile change the person refuses is never signed or published
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool
    And the shell <theme> "theme"
    And the shell is signed in
    And a mounted applet granted "relay" that has said hello
    When the applet publishes a kind 0 event with content '{"name":"bob"}' over its port
    Then the host was asked "Update your profile" marked "destructive" for applet "chat"
    When the host answers the consent prompt with no
    Then the applet's publish failed with "denied:consent"
    And the fake pool published nothing

    Examples:
      | modules | theme          |
      | kernl's | offers         |
      | no      | does not offer |
      | the example host's | does not offer |

  Scenario Outline: an outbox publish of a destructive change asks first
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool
    And the shell <theme> "theme"
    And the shell is signed in
    And a mounted applet granted "outbox" that has said hello
    When the applet sends "outbox.publish" for a kind 3 event over its port
    Then the host was asked "Change who you follow" marked "destructive" for applet "chat"
    When the host answers the consent prompt with no
    Then the applet received "outbox.publish.result" failing with "denied:consent"
    And the fake pool published nothing

    Examples:
      | modules | theme          |
      | kernl's | offers         |
      | no      | does not offer |
      | the example host's | does not offer |

  Scenario Outline: a destructive publish from a window the shell did not plan goes nowhere
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool
    And the shell <theme> "theme"
    And the shell is signed in
    When a rogue window registered outside the shell is granted "relay", sends its hello and publishes a kind 0 event
    Then the rogue window got no answer
    And the host was not asked for consent
    And the fake pool published nothing

    Examples:
      | modules | theme          |
      | kernl's | offers         |
      | no      | does not offer |
      | the example host's | does not offer |

  Rule: every write is put to the person, and a routine one may be allowed for a while

    Scenario: a routine write waits for the person, who may allow it once
      Given a kernl shell over that host and pool
      And the shell is signed in
      And a mounted applet granted "relay" that has said hello
      When the applet publishes a kind 1 event with content 'hello' over its port
      Then the host was asked "Publish a post" marked "routine" for applet "chat"
      And the signing prompt offers these timed answers:
        | ms       |
        | 300000   |
        | 600000   |
        | 3600000  |
        | 86400000 |
      When the host answers the signing prompt "once"
      Then the applet's publish succeeded

    Scenario: a timed answer lets the same window's routine writes through
      Given a kernl shell over that host and pool
      And the shell is signed in
      And a mounted applet granted "relay" that has said hello
      When the applet publishes a kind 1 event with content 'hello' over its port
      And the host answers the signing prompt with a timed lease of 300000 ms
      Then the applet's publish succeeded
      When the applet publishes a kind 1 event with content 'again' over its port
      Then the host was asked for consent 1 time
      And the applet's publish succeeded

    Scenario Outline: a timed answer leases the window for the length the person chose
      Given a kernl shell over that host and pool whose clock can be moved
      And the shell is signed in
      And a mounted applet granted "relay" that has said hello
      When the applet publishes a kind 1 event with content 'hello' over its port
      And the host answers the signing prompt with a timed lease of <ms> ms
      And the applet publishes a kind 1 event with content 'again' over its port
      Then the host was asked for consent 1 time
      And <spent> minutes pass
      When the applet publishes a kind 1 event with content 'again' over its port
      Then the host was asked for consent 2 times
      And the last consent question was "Publish a post" marked "routine"

      Examples:
        | ms       | spent |
        | 300000   | 5     |
        | 600000   | 10    |
        | 3600000  | 60    |
        | 86400000 | 1440  |

    Scenario: a host may offer its own lease lengths
      Given a kernl shell over that host and pool offering signing leases of "60, 3600" seconds
      And the shell is signed in
      And a mounted applet granted "relay" that has said hello
      When the applet publishes a kind 1 event with content 'hello' over its port
      Then the host was asked "Publish a post" marked "routine" for applet "chat"
      And the signing prompt offers these timed answers:
        | ms      |
        | 60000   |
        | 3600000 |
      When the host answers the signing prompt with a timed lease of 3600000 ms
      Then the applet's publish succeeded
      When the applet publishes a kind 1 event with content 'again' over its port
      Then the host was asked for consent 1 time

    Scenario: a timed answer naming a lease the prompt did not offer is refused
      Given a kernl shell over that host and pool
      And the shell is signed in
      And a mounted applet granted "relay" that has said hello
      When the applet publishes a kind 1 event with content 'hello' over its port
      And the host answers the signing prompt with a timed lease of 60000 ms
      Then the applet's publish failed with "denied:consent"
      And the fake pool published nothing

    Scenario: a timed answer never covers a write that replaces the person's record
      Given a kernl shell over that host and pool
      And the shell is signed in
      And a mounted applet granted "outbox" that has said hello
      When the applet sends "outbox.publish" for a kind 1 event over its port
      And the host answers the signing prompt with a timed lease of 300000 ms
      Then the applet's outbox publish succeeded on "wss://relay.damus.io"
      When the applet sends "outbox.publish" for a kind 3 event over its port
      Then the host was asked for consent 2 times
      And the last consent question was "Change who you follow" marked "destructive"
      And the signing prompt offers no timed answer
      When the host answers the signing prompt "once"
      Then the applet's outbox publish succeeded on "wss://relay.damus.io"
      When the applet sends "outbox.publish" for a kind 3 event over its port
      Then the host was asked for consent 3 times

    Scenario: signing in as someone else ends the lease
      Given a kernl shell over that host and pool
      And the shell is signed in
      And a mounted applet granted "relay" that has said hello
      When the applet publishes a kind 1 event with content 'hello' over its port
      And the host answers the signing prompt with a timed lease of 300000 ms
      And the shell logs in with a password account named "carol"
      When the applet publishes a kind 1 event with content 'again' over its port
      Then the host was asked for consent 2 times

    Scenario: a refused routine write is never signed
      Given a kernl shell over that host and pool
      And the shell is signed in
      And a mounted applet granted "relay" that has said hello
      When the applet publishes a kind 1 event with content 'hello' over its port
      And the host answers the signing prompt "deny"
      Then the applet's publish failed with "denied:consent"
      And the fake pool published nothing
