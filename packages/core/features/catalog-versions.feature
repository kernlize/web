Feature: An applet's versions
  The store can list every version of one applet: the applet's own manifest,
  which its address always opens, and each pinned version its publisher
  published that names it. Only the publisher's own signed manifests count,
  so nobody else can add a version to someone's applet.

  Scenario: an applet's own manifest and its pinned versions, newest first
    Given the fake pool serves applet "chat" at 5 with pinned versions at "2,4" and an older copy at 3
    When the versions of applet "chat" are listed
    Then the versions are "latest@5,pinned@4,pinned@2"
    And the latest version's address opens applet "chat"
    And every pinned version's address names its event
    And the versions were asked for applet "chat" and the pinned versions naming it

  Scenario: what is not a version of the applet
    Given the fake pool serves applet "chat" at 5 and pinned versions of it signed by someone else, forged, of "notes", rooted at "chat" at 6 and the same one twice at 4
    And the pool also serves a pinned version at 7 derived from "notes" in the line rooted at "chat"
    When the versions of applet "chat" are listed
    Then the versions are "latest@5,pinned@6,pinned@4"

  Scenario: a pinned version names its commit
    Given the fake pool serves applet "chat" at 5 with a pinned version at 4 from commit "0123456789abcdef0123456789abcdef01234567"
    When the versions of applet "chat" are listed
    Then the pinned version names commit "0123456789abcdef0123456789abcdef01234567"

  Scenario: a root applet's versions
    Given the fake pool serves a root applet at 5 with a pinned version at 3
    When the versions of the root applet are listed
    Then the versions are "latest@5,pinned@3"
    And the versions were asked for the root applet without a name

  Scenario Outline: the applet a manifest is a version of
    Given a <manifest> manifest
    Then its version coordinate is <coordinate>

    Examples:
      | manifest                    | coordinate          |
      | named "chat"                | the "chat" applet   |
      | pinned with parent "chat"   | the "chat" applet   |
      | pinned with root "chat"     | the "chat" applet   |
      | pinned naming no applet     | none                |

  Scenario: only pinned versions are found while the applet's own manifest is not
    Given the fake pool serves only pinned versions of applet "chat" at "1,2" and a broken manifest
    When the versions of applet "chat" are listed
    Then the versions are "pinned@2,pinned@1"

  Scenario Outline: a coordinate that names no applet lists nothing and asks nobody
    When the versions of "<coordinate>" are listed
    Then there are no versions
    And nobody was asked for versions

    Examples:
      | coordinate          |
      | 5129:abc:           |
      | 35129:not-a-key:chat |

  Scenario: a relay that fails or never finishes keeps what it sent
    Given the fake pool streams applet "chat" at 5, then fails
    When the versions of applet "chat" are listed
    Then the versions are "latest@5"
    Given the fake pool streams applet "chat" at 5 and never finishes
    When the versions of applet "chat" are listed waiting 20 ms
    Then the versions are "latest@5"

  Scenario: the shell lists versions through its own pool and keeps what it finds
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"
    And the pool also serves a pinned version of "chat" at 4
    And a kernl shell over that host and pool
    When the shell lists the versions of applet "chat"
    Then the versions are "latest@1700000000,pinned@4"
    And the shell's event store holds every version
