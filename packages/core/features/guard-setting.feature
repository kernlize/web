Feature: The person's guard setting
  The person at the keyboard picks the guard's profile, or turns it off, and
  the shell remembers the choice in the host's storage. A host chooses which
  profiles are on offer and where a fresh shell starts, or builds the shell
  with no guard at all; it cannot hide off from the person (D-086).

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario: a fresh shell starts in balanced and offers kernl's three profiles
    Given a kernl shell over that host and pool
    Then the shell guard setting is "balanced"
    And the shell guard offers "strict, balanced, relaxed" and starts in "balanced"

  Scenario Outline: the person's last choice is what the next boot starts in
    Given a kernl shell over that host and pool
    When the shell guard profile is set to "<setting>"
    Then the host storage remembers the guard setting "<setting>"
    When the shell is booted again over the same storage
    Then the shell guard setting is "<setting>"

    Examples:
      | setting  |
      | strict   |
      | relaxed  |
      | off      |
      | balanced |

  Scenario: with the guard off its limits are off, and the kernel's protections stay on
    Given a kernl shell over that host and pool
    When the shell guard profile is set to "off"
    Then the shell guard has no limits in force
    And the shell guard describes its limits as off and the rest as on

  Scenario: with the guard off an applet that floods is never quarantined
    Given a kernl shell over that host and pool
    And a mounted applet granted "relay" that has said hello
    When the shell guard profile is set to "off"
    And the applet sends 450 "storage.get" requests over its port, 0 ms apart
    Then "storage.get" requests 1 to 450 were answered
    And the host was told of no revocation

  Scenario: turning the guard off hands on what a hidden applet was holding
    Given a kernl shell over that host and pool
    And a mounted applet granted "relay" that has said hello
    When the applet window becomes "hidden"
    And the applet sends 2 "storage.set" requests over its port, 0 ms apart
    Then "storage.set" requests 1 to 2 got no answer
    When the shell guard profile is set to "off"
    Then "storage.set" requests 1 to 2 were answered
    When the applet sends 1 "storage.set" requests over its port, 0 ms apart
    Then "storage.set" requests 3 to 3 were answered

  Scenario: a remembered setting the host no longer offers falls back to where the host starts
    Given the host storage already remembers the guard setting "relaxed"
    And a kernl shell whose host offers the guard profiles "strict, party" starting in "party"
    Then the shell guard setting is "party"

  Scenario: a remembered setting that cannot be read is ignored
    Given the host storage holds "not json" as the guard setting
    And a kernl shell over that host and pool
    Then the shell guard setting is "balanced"

  Scenario: a host may offer five profiles of its own, and off beside them
    Given a kernl shell whose host offers the guard profiles "strict, balanced, party, relaxed, calm"
    Then the shell guard offers "strict, balanced, party, relaxed, calm" and starts in "strict"
    When the shell guard profile is set to "party"
    Then the shell guard setting is "party"
    When the shell guard profile is set to "off"
    Then the shell guard has no limits in force

  Scenario: a host may override one of kernl's profiles
    Given a kernl shell whose host offers kernl's profiles with balanced's burst at 16
    Then the shell guard limit "ingressBurst" is 16

  Scenario: a host may start a fresh shell with the guard off
    Given a kernl shell whose host starts the guard "off"
    Then the shell guard setting is "off"
    And the shell guard has no limits in force

  Scenario Outline: a host's guard the person could not use refuses the shell
    When a kernl shell is built whose host offers the guard profiles "<ids>" starting in "<initial>"
    Then building the shell failed with "<reason>"

    Examples:
      | ids         | initial | reason                             |
      | strict, off | strict  | invalid:guard-profile-reserved:off |
      | strict      | relaxed | invalid:guard-initial:relaxed      |

  Scenario: a setting not on offer is refused and nothing is remembered
    Given a kernl shell over that host and pool
    When the person asks the shell guard for "party"
    Then the shell guard refused with "invalid:guard-profile:party"
    And the shell guard setting is "balanced"
    And the host storage remembers no guard setting

  Scenario: a host that drops the guard has none, and nothing is counted or held
    Given a kernl shell over that host and pool with no guard
    Then the shell has no guard
    Given a mounted applet granted "relay" that has said hello
    When the applet window becomes "hidden"
    And the applet sends 450 "storage.get" requests over its port, 0 ms apart
    Then "storage.get" requests 1 to 450 were answered
    And the host was told of no revocation
