package com.fenceestimator.app.cloud

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The rules an email follows on the phone. The office's copy is tests/ for mail-render.mjs. */
class MailTextTest {
    private fun p(address: String, name: String = "") = MailPerson(name, address)

    @Test
    fun `addresses are split, tidied and checked`() {
        val r = MailText.addresses("Ann Lee <ANN@x.com>, bob@y.org; ann@x.com\nnot-an-address, a b@c.com")
        assertEquals(listOf("ann@x.com", "bob@y.org"), r.ok)
        assertEquals(listOf("not-an-address", "a b@c.com"), r.bad)
        assertEquals(emptyList<String>(), MailText.addresses(" , ;").ok)
    }

    @Test
    fun `reply and forward prefixes never stack`() {
        assertEquals("Re: Fence", MailText.replySubject("RE: Fwd: re[2]: Fence"))
        assertEquals("Fwd: Fence", MailText.replySubject("Re: Fence", forward = true))
        assertEquals("Re: Recap", MailText.replySubject("Recap"))
    }

    @Test
    fun `a quote keeps depth and the header stays one line`() {
        assertEquals("\n\nOn Monday Ann wrote:\n> hi\n>> before\n", MailText.quoted("hi\r\n> before\n\n", "On Monday\nAnn wrote:"))
    }

    @Test
    fun `a reply goes to Reply-To, never to the company itself or its routing address`() {
        val own = listOf("office@fence.com")
        val one = MailText.replyTo(
            sentByUs = false, from = "ann@x.com", replyTo = listOf(p("ann.real@x.com")),
            to = listOf(p("office@fence.com"), p("bob@y.org")), cc = listOf(p("abc@reply.fence.app"), p("ANN.real@x.com")),
            all = false, own = own, replyDomain = "reply.fence.app"
        )
        assertEquals(listOf("ann.real@x.com"), one.to)
        assertEquals(emptyList<String>(), one.cc)
        val all = MailText.replyTo(
            sentByUs = false, from = "ann@x.com", replyTo = emptyList(),
            to = listOf(p("office@fence.com"), p("bob@y.org")), cc = listOf(p("abc@reply.fence.app")),
            all = true, own = own, replyDomain = "reply.fence.app"
        )
        assertEquals(listOf("ann@x.com"), all.to)
        assertEquals(listOf("bob@y.org"), all.cc)
        // Answering a letter the company sent writes to the same people again.
        val ours = MailText.replyTo(true, "office@fence.com", emptyList(), listOf(p("ann@x.com")), emptyList(), false, own)
        assertEquals(listOf("ann@x.com"), ours.to)
    }

    @Test
    fun `mail through the open reply address is always flagged, and a forged own address loudly`() {
        val own = listOf("office@fence.com")
        assertNull(MailText.senderWarning("imap", "office@fence.com", own, "r.app"))
        assertEquals(MailText.SenderWarning.UNVERIFIED, MailText.senderWarning("resend_inbound", "ann@x.com", own, "r.app"))
        assertEquals(MailText.SenderWarning.OWN_ADDRESS, MailText.senderWarning("resend_inbound", "Office@fence.com", own, "r.app"))
        assertEquals(MailText.SenderWarning.OWN_ADDRESS, MailText.senderWarning("resend_inbound", "x@r.app", own, "r.app"))
    }

    @Test
    fun `html becomes words without its scripts`() {
        assertEquals("Hi Ann & Bob\nBye", MailText.fromHtml("<style>p{}</style><p>Hi Ann &amp; Bob</p><script>x()</script>Bye"))
        assertEquals("<b> '", MailText.fromHtml("&lt;b&gt; &#39;"))
    }

    @Test
    fun `the address book is people written to, newest first, then customers`() {
        val book = MailText.addressBook(
            sent = listOf(
                MailText.Written(listOf(p("bob@y.org")), "2026-12-12"),
                MailText.Written(listOf(p("ann@x.com", "Ann Lee"), p("me@fence.com")), "2026-12-01"),
                MailText.Written(listOf(p("k@reply.app")), "2026-12-13")
            ),
            customers = listOf(p("zed@z.com", "Zed"), p("bob@y.org", "Bob Ray"), p("", "No email")),
            own = listOf("me@fence.com"), replyDomain = "reply.app"
        )
        assertEquals(listOf("bob@y.org", "ann@x.com", "zed@z.com"), book.map { it.address })
        assertEquals("Bob Ray", book.first().name)
        assertEquals(listOf("ann@x.com"), MailText.suggest(book, "bob@y.org, le").map { it.address })
        assertEquals("bob@y.org, ann@x.com, ", MailText.pick("bob@y.org, le", "ann@x.com"))
        assertEquals("ann@x.com, ", MailText.pick("an", "ann@x.com"))
    }

    @Test
    fun `blanks are found and payment links never wait in a queue`() {
        assertEquals(listOf("first_name"), MailText.unfilled("Hi {{ First_Name }}", "{{first_name}}"))
        assertNull(MailText.withoutPayLinks("See https://fenceflowapp.com/q"))
        assertEquals("Hi\n\nBye", MailText.withoutPayLinks("Hi\n\nPay here: https://buy.stripe.com/abc\n\nBye"))
    }

    @Test
    fun `a file name is safe in a storage path`() {
        assertEquals("photo 1.jpg", MailText.fileName("../../photo 1.jpg"))
        assertEquals("file", MailText.fileName(".."))
        assertEquals("Cloture.pdf", MailText.fileName("Clôture.pdf"))
        val long = MailText.fileName("a".repeat(200) + ".pdf")
        assertTrue(long.length <= 120 && long.endsWith(".pdf"))
    }

    // ---- what the server answered ----

    private fun answer(status: Int, json: String) = MailApi.Answer(
        status, if (json.isBlank()) JsonObject(emptyMap()) else cloudJson.parseToJsonElement(json).jsonObject, json
    )

    @Test
    fun `an answer that never came is unsure, not failed`() {
        assertEquals(MailApi.SendState.UNSURE, MailApi.judge(answer(0, "")).state)
        assertEquals(MailApi.SendState.UNSURE, MailApi.judge(answer(502, """{"state":"sending","message":"x"}""")).state)
        assertEquals(MailApi.SendState.SENT, MailApi.judge(answer(200, """{"ok":true,"state":"sent"}""")).state)
        assertTrue(MailApi.judge(answer(200, """{"duplicate":true,"state":"sent"}""")).duplicate)
        val failed = MailApi.judge(answer(422, """{"state":"failed","message":"Refused.","detail":"No such user"}"""))
        assertEquals(MailApi.SendState.FAILED, failed.state)
        assertEquals("Refused. No such user", failed.why)
        assertEquals(MailApi.SendState.REFUSED, MailApi.judge(answer(429, """{"error_code":"rate_limited","message":"Too many."}""")).state)
    }

    @Test
    fun `the sender for an answer is the mailbox it came to, while that still works`() {
        val s = MailSenders(
            accounts = listOf(MailAccount("a", "a@f.com", status = "connected"), MailAccount("b", "b@f.com", status = "auth_failed")),
            fenceflow = MailFenceFlow(sendAvailable = true, accountId = "ff", replyMode = "inbound", replyToPreview = "t@r.app")
        )
        assertEquals(listOf("a", MailApi.FENCEFLOW), s.usable)
        assertEquals("a", s.answering(MailMessage(accountId = "a")))
        assertNull(s.answering(MailMessage(accountId = "b")))
        assertEquals(MailApi.FENCEFLOW, s.answering(MailMessage(accountId = "ff")))
        assertEquals("r.app", s.replyDomain)
        assertFalse(MailApi.FENCEFLOW in s.copy(fenceflow = s.fenceflow.copy(needsCompanyEmail = true)).usable)
    }

    @Test
    fun `rows with empty columns still read`() {
        val m = cloudJson.decodeFromString<MailMessage>("""{"id":"1","from_name":null,"to_list":[{"name":null,"address":"a@b.co"}],"cc_list":null}""")
        assertEquals("a@b.co", m.toList.single().label)
        val o = cloudJson.decodeFromString<MailOpened>("""{"state":"ok","html":null,"text":"hi","attachments":[{"idx":0,"filename":null,"size":3,"state":"stored"}]}""")
        assertEquals("hi", o.words)
    }
}
