Feature: Files an applet keeps in this browser
  The `fs` domain (NAP-FS) gives applets one shared root, `/files`, kept in the
  browser's origin-private file system (D-090). The person switches it on in
  Settings; until then, and in a browser that cannot write there, no applet is
  offered it. Every applet the person grants the domain sees the same files, so
  one applet can open what another saved. Switching off refuses every applet at
  once. A picker asks the person through the shell and hands back paths in
  `/files`, never anything about the device.

  Background:
    Given a kernl host over empty storage
    And a fake applesauce pool serving a signed manifest for "chat" requiring "relay"

  Scenario: the files are off until the person switches them on
    Given a kernl shell over that host and pool whose files live in memory
    Then the shell does not offer "fs"
    And the shell says the files are not switched on

  Scenario: switched on, the person's grant is what puts the files in an applet's environment
    Given the person switched the files on
    And a kernl shell over that host and pool whose files live in memory
    When the shell resolves the manifest address
    And the shell plans the summary
    Then the plan environment does not offer "fs"
    When the shell allows "fs" for the resolved applet
    And the shell plans the summary
    Then the plan environment offers "fs"

  Scenario: a granted applet saves a file and reads it back
    Given the person switched the files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet asks for the files' roots
    Then the applet is told of the root "/files"
    When the applet writes "hello" to "/files/note.txt"
    Then the applet's write committed 5 bytes
    When the applet reads "/files/note.txt"
    Then the applet reads back "hello"
    And the applet's listing of "/files" names "note.txt"

  Scenario: what one applet saved, the shell sees in the same files
    Given the person switched the files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet writes "shared" to "/files/shared.txt"
    Then the shell's own listing of "/files" names "shared.txt"

  Scenario: a watching applet hears about a change
    Given the person switched the files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet watches "/files"
    And the applet writes "x" to "/files/new.txt"
    Then the applet hears that "/files/new.txt" was created

  Scenario Outline: a path outside the files is refused before anything is touched
    Given the person switched the files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet reads "<path>"
    Then the applet's read is refused with "<reason>"

    Examples:
      | path                 | reason       |
      | /files/../etc/passwd | invalid-path |
      | /etc/passwd          | not-found    |
      | /files-private/a     | not-found    |

  Scenario: switching off refuses an applet that is already running
    Given the person switched the files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the person switches the files off
    And the applet reads "/files/note.txt"
    Then the applet's read is refused with "policy-denied"

  Scenario: the person picks a file for the applet
    Given the person switched the files on
    And a kernl shell whose files live in memory, where the person picks "/files/report.md"
    And the shell's files hold "/files/report.md"
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person to pick a file
    Then the person was asked to "Choose a file"
    And the applet was handed "/files/report.md"

  Scenario: a picker the person cancels tells the applet so
    Given the person switched the files on
    And a kernl shell whose files live in memory, where the person cancels every picker
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person to pick a file
    Then the applet's picker is refused with "cancelled"

  Scenario: a host that draws no picker cancels every picker
    Given the person switched the files on
    And a kernl shell over that host and pool whose files live in memory
    And a mounted applet granted "fs" that has said hello
    When the applet asks the person to pick a file
    Then the applet's picker is refused with "cancelled"

  Scenario: a browser that cannot keep files never offers them
    Given the person switched the files on
    And a kernl shell over that host and pool in a browser that cannot keep files
    Then the shell does not offer "fs"
    And the shell says this browser cannot keep files

  Scenario: a host that names no files module never offers files
    Given the person switched the files on
    And the shell loads no modules
    And a kernl shell over that host and pool whose files live in memory
    Then the shell does not offer "fs"
