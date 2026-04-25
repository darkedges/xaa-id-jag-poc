package com.darkedges.xaa.idp.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.savedrequest.HttpSessionRequestCache;
import org.springframework.security.web.savedrequest.SavedRequest;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/**
 * Two-step IdenX login controller (demo mode).
 * <p>
 * Step 1 - {@code GET /login}: email entry form.<br>
 * Step 2 - {@code POST /login/initiate}: store email in session, redirect to OTP page.<br>
 * Step 3 - {@code GET /login/otp}: OTP form (shows the entered email).<br>
 * Step 4 - {@code POST /login/otp}: accept any 6-digit code, authenticate the user,
 * save the SecurityContext to the HTTP session, then redirect to the original
 * OAuth2 authorization request (from {@link HttpSessionRequestCache}).
 */
@Controller
public class LoginController {

    private static final String SESSION_EMAIL_KEY = "login_email";

    private final HttpSessionSecurityContextRepository securityContextRepository =
            new HttpSessionSecurityContextRepository();

    private final HttpSessionRequestCache requestCache = new HttpSessionRequestCache();

    /** Render the email-entry login page. */
    @GetMapping("/login")
    public String loginPage(HttpServletRequest request, HttpSession session, Model model) {
        String email = resolveLoginHint(request, session);
        if (email != null) {
            model.addAttribute("email", email);
        }
        return "login";
    }

    /**
     * Receive the email from the login form, store it in the HTTP session,
     * then redirect to the OTP page.
     */
    @PostMapping("/login/initiate")
    public String initiateLogin(@RequestParam String email, HttpSession session) {
        if (email == null || email.isBlank()) {
            return "redirect:/login?error=email_required";
        }
        session.setAttribute(SESSION_EMAIL_KEY, email.trim().toLowerCase());
        return "redirect:/login/otp";
    }

    /** Render the OTP entry page, showing the email that was entered. */
    @GetMapping("/login/otp")
    public String otpPage(HttpSession session, Model model) {
        String email = (String) session.getAttribute(SESSION_EMAIL_KEY);
        if (email == null) {
            return "redirect:/login";
        }
        model.addAttribute("email", email);
        if (session.getAttribute("otp_error") != null) {
            model.addAttribute("error", true);
            session.removeAttribute("otp_error");
        }
        return "otp";
    }

    /**
     * Verify the OTP.  In demo mode any 6 digits are accepted.
     * Authenticates the user, persists the SecurityContext to the HTTP session,
     * then restores the original OAuth2 /oauth2/authorize request.
     */
    @PostMapping("/login/otp")
    public String verifyOtp(
            @RequestParam String otp,
            HttpSession session,
            HttpServletRequest request,
            HttpServletResponse response) {

        String email = (String) session.getAttribute(SESSION_EMAIL_KEY);
        if (email == null) {
            return "redirect:/login";
        }

        // Demo mode: accept any sequence of exactly 6 digits
        String digits = otp == null ? "" : otp.replaceAll("\\D", "");
        if (digits.length() != 6) {
            session.setAttribute("otp_error", true);
            return "redirect:/login/otp";
        }

        // Authenticate the user - demo mode allows any email with any valid OTP
        Authentication auth = new UsernamePasswordAuthenticationToken(
                email, null, List.of(new SimpleGrantedAuthority("ROLE_USER")));

        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);

        // Persist to the HTTP session so subsequent requests in the same session are authenticated
        securityContextRepository.saveContext(context, request, response);

        // Clean up session data
        session.removeAttribute(SESSION_EMAIL_KEY);

        // Redirect to the original OAuth2 authorization request that triggered the login
        SavedRequest savedRequest = requestCache.getRequest(request, response);
        if (savedRequest != null) {
            return "redirect:" + savedRequest.getRedirectUrl();
        }

        // Fallback - should not normally be reached in the PKCE popup flow
        return "redirect:/";
    }

    private String resolveLoginHint(HttpServletRequest request, HttpSession session) {
        String sessionEmail = (String) session.getAttribute(SESSION_EMAIL_KEY);
        if (sessionEmail != null && !sessionEmail.isBlank()) {
            return sessionEmail;
        }

        String requestHint = request.getParameter("login_hint");
        if (requestHint != null && !requestHint.isBlank()) {
            return requestHint.trim().toLowerCase();
        }

        SavedRequest savedRequest = requestCache.getRequest(request, null);
        if (savedRequest == null) {
            return null;
        }

        Map<String, String> params = UriComponentsBuilder.fromUriString(savedRequest.getRedirectUrl())
                .build()
                .getQueryParams()
                .toSingleValueMap();
        String savedHint = params.get("login_hint");
        if (savedHint == null || savedHint.isBlank()) {
            return null;
        }
        return URLDecoder.decode(savedHint, StandardCharsets.UTF_8).trim().toLowerCase();
    }
}
