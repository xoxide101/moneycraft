// Test library: one book, mapped to one chapter. The book is "The C Programming
// Language" by Kernighan and Ritchie, chapter 1, "A Tutorial Introduction".
// One card per section, then the cards the method asks for: the reason, the
// trap, the try, the break and the pointer forward.

export const books = [
  {
    group: 'Chapter 1: A Tutorial Introduction',
    topics: [
      ['1.1 Getting started', 'The first program prints hello, world. Build it with cc hello.c -o hello, then run ./hello.'],
      ['1.2 Variables and arithmetic', 'int holds a whole number. A while loop prints a Fahrenheit to Celsius table, and integer division drops the rest.'],
      ['1.3 The for statement', 'The same table in one line: for (fahr = 0; fahr <= 300; fahr = fahr + 20).'],
      ['1.4 Symbolic constants', '#define LOWER 0, UPPER 300, STEP 20. A name beats a number that repeats.'],
      ['1.5 Character input and output', 'getchar reads one character, putchar writes one. EOF ends the loop: while ((c = getchar()) != EOF).'],
      ['1.6 Arrays', 'int ndigit[10] counts each digit. ++ndigit[c - \'0\'] moves the count by the character value.'],
      ['1.7 Functions', 'power(m, n) returns a value. Declare it before the first call, or the compiler guesses the type.'],
      ['1.8 Arguments', 'C passes a copy of each argument. A function cannot change the caller\'s number.'],
      ['1.9 Character arrays', 'getline() and copy() build on a char array. A string ends at \'\\0\', so the array needs room for it.'],
      ['1.10 External variables', 'A variable defined outside a function lives for the whole program. Define it once, declare it with extern.'],
      ['Why this chapter', 'Every later chapter uses these ten ideas. A gap here becomes a wrong program in chapter 4.'],
      ['The trap', 'Integer division and a missing \'\\0\' are the two faults a beginner meets first.'],
      ['Try it', 'Type the temperature table. Change 20 to 5 and read the new step. Then delete a \';\' and read the error.'],
      ['What breaks', 'A single = in a test is an assignment, not a compare. The compiler warns; the program still runs.'],
      ['Carry forward', '1.9 comes back in chapter 4 with more checks on getline, and in chapter 5 with pointers.'],
    ],
  },
];
