package com.fenceestimator.app.cloud

/**
 * THE HOMEOWNER'S COPY OF THE HOA LETTER, decided away from the screen.
 *
 * The owner asked for the association's wording to go to the customer's email,
 * so the customer can send it on with everything the board needs. hoa-letter
 * has always done that (recipient "customer", its default) and the office has
 * a button for it; the phone only offered the association's own address.
 *
 * Two small rules live here so they can be tested:
 *  - who may see the button: only somebody allowed to see the customer's
 *    contact details, because the window names the address it goes to;
 *  - which address to report afterwards: the one the SERVER used. hoa-letter
 *    reads the job as saved online, so a phone whose edit of the email has not
 *    synced yet would otherwise say "sent to" an address nothing went to.
 */
object HoaLetterSend {

    enum class CustomerButton {
        /** Not offered: this login may not see the customer's email. */
        HIDDEN,
        /** Offered but off: the job has no customer email. */
        NO_ADDRESS,
        READY,
    }

    fun customerButton(customerEmail: String, canSeeCustomerContact: Boolean): CustomerButton = when {
        !canSeeCustomerContact -> CustomerButton.HIDDEN
        customerEmail.isBlank() -> CustomerButton.NO_ADDRESS
        else -> CustomerButton.READY
    }

    /** What to report it was sent to: the server's word, or what was shown if it said nothing. */
    fun sentTo(shown: String, used: String): String = used.trim().ifEmpty { shown.trim() }

    /**
     * True when the server sent to a different address from the one this phone
     * showed in the window, so the screen has to say so. Case and spaces are
     * not a difference: mail addresses are compared as people type them.
     */
    fun wentElsewhere(shown: String, used: String): Boolean {
        val u = used.trim()
        return u.isNotEmpty() && !u.equals(shown.trim(), ignoreCase = true)
    }
}
