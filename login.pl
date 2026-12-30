# Waits for the browser to come back from Spotify's login, and prints what it
# brought along. Usage: login.pl <port> <seconds>
use strict;
use warnings;
use IO::Socket::INET;

my ($port, $seconds) = @ARGV;
$SIG{ALRM} = sub { exit 1 };
alarm $seconds;

# Only programs on this Mac can reach it.
my $server = IO::Socket::INET->new(LocalAddr => "127.0.0.1", LocalPort => $port, Listen => 5, ReuseAddr => 1) or exit 1;
while (my $browser = $server->accept) {
    # Some browsers open connections they never use.
    my $request = eval {
        local $SIG{ALRM} = sub { die };
        my $left = alarm 5;
        my $line = <$browser>;
        alarm $left;
        $line;
    } // "";
    my ($answer) = $request =~ m{^GET /callback\?(\S*) HTTP};
    my $text = !defined $answer ? "" : $answer =~ /(^|&)code=/
        ? "Done. You can close this page and go back to Sift."
        : "Spotify didn't connect your account. You can close this page.";
    my $status = defined $answer ? "200 OK" : "404 Not Found";
    my $page = "<!doctype html><meta charset=utf-8><title>Sift</title>"
        . "<body style=\"font: 18px system-ui; text-align: center; margin-top: 30vh; color-scheme: light dark\">$text";
    print $browser "HTTP/1.1 $status\r\nContent-Type: text/html\r\nContent-Length: " . length($page) . "\r\nConnection: close\r\n\r\n$page";
    close $browser;
    if (defined $answer) {
        print $answer;
        exit 0;
    }
}
