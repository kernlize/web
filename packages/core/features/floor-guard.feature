Feature: Floor: a shell's guard sees every message first, whatever modules are loaded
  When a host builds the shell with a guard, the pipeline sits in front of
  kehto's bridge, and no module removes it or moves a message past it. Its
  limits are the person's to set, off included; only the host may build a
  shell without one (SOUL §3, D-020, D-061, D-086).

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario Outline: an applet without a name, a pinned version or a root applet, is guarded and answered like any other
    Given the fake pool also serves a <which> of "chat"
    And a kernl shell over that host and pool
    And that <which> is mounted
    When the applet sends its hello through the shell
    And the applet asks "shell.ready" over its port
    Then the applet received a "shell.init"

    Examples:
      | which          |
      | pinned version |
      | root applet    |

  Scenario Outline: a fresh shell starts in the balanced profile
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool without a blob fetcher
    And the shell <theme> "theme"
    Then the shell guard profile is "balanced" with mitigations described

    Examples:
      | modules | theme          |
      | kernl's | offers         |
      | no      | does not offer |
      | the example host's | does not offer |

  Scenario Outline: the message that crosses the limit is never answered
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool
    And the shell <theme> "theme"
    And a mounted applet
    When the applet sends its hello through the shell
    And the applet asks "shell.ready" over its port
    And the applet sends "storage.get" one message at a time until the guard quarantines it
    Then the host was told the window was revoked for "quarantine"
    And every message before it was answered
    And the message that crossed the limit was never answered

    Examples:
      | modules | theme          |
      | kernl's | offers         |
      | no      | does not offer |
      | the example host's | does not offer |

  Scenario Outline: a hidden applet's requests are held until it is visible
    Given the shell loads <modules> modules
    And a kernl shell over that host and pool
    And the shell <theme> "theme"
    And a mounted applet granted "relay" that has said hello
    When the applet window becomes "hidden"
    And the applet sends 1 "storage.set" requests over its port, 0 ms apart
    Then "storage.set" requests 1 to 1 got no answer
    When the applet window becomes "focused"
    Then "storage.set" requests 1 to 1 were answered

    Examples:
      | modules | theme          |
      | kernl's | offers         |
      | no      | does not offer |
      | the example host's | does not offer |
